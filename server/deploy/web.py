"""Deploy da IARA web: build local, upload, nginx no VPS.

    python deploy/web.py              # build + upload + configura o nginx
    python deploy/web.py --pular-build
    python deploy/web.py --dominio app.iara.ia.br

Credenciais do VPS vem do ambiente, como em vps.py:
    VPS_HOST, VPS_USER (padrao root), VPS_PASSWORD, VPS_PORT (padrao 22)

Por que o build e local e nao no servidor: instalar Node e 200 MB de
node_modules no VPS que roda o agente de voz e pedir para a producao competir
por CPU com um bundler. O resultado do build sao quatro arquivos estaticos;
e isso que viaja.
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

# Mesma convencao do codes.py: deploy/ nao e pacote, entao o diretorio
# entra no path e o modulo vem pelo nome.
sys.path.insert(0, str(Path(__file__).resolve().parent))

import vps  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent.parent
WEB = RAIZ / "web"
DIST = WEB / "dist"
PASSO = Path(__file__).resolve().parent / "steps" / "09_web.sh"


def construir() -> None:
    """Roda o build do Vite, com o type check que o script `build` ja embute."""
    if not (WEB / "node_modules").exists():
        print("=== npm install ===")
        _npm(["install"])

    print("=== npm run build ===")
    _npm(["run", "build"])

    if not (DIST / "index.html").exists():
        sys.exit(f"build terminou sem index.html em {DIST}")


def _npm(argumentos: list[str]) -> None:
    # shell=True no Windows: `npm` e um .cmd, e sem isso o CreateProcess nao
    # o encontra.
    codigo = subprocess.call(
        ["npm", *argumentos],
        cwd=WEB,
        shell=os.name == "nt",
    )
    if codigo != 0:
        sys.exit(f"npm {' '.join(argumentos)} falhou com codigo {codigo}")


def empacotar() -> Path:
    """Tar com o CONTEUDO de dist na raiz, nao a pasta dist.

    O 09_web.sh confere `index.html` na raiz do pacote justamente para
    denunciar um tar montado com a pasta por fora.
    """
    destino = Path(tempfile.gettempdir()) / "iara-web.tar.gz"
    with tarfile.open(destino, "w:gz") as tar:
        for item in sorted(DIST.iterdir()):
            tar.add(item, arcname=item.name)
    tamanho = destino.stat().st_size / 1024
    print(f"=== pacote: {destino} ({tamanho:.0f} KB) ===")
    return destino


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pular-build", action="store_true", help="usa o dist que ja existe")
    parser.add_argument("--dominio", default="", help="padrao: WEB_DOMAIN do .env, ou app.iara.ia.br")
    args = parser.parse_args()

    if not args.pular_build:
        construir()
    elif not (DIST / "index.html").exists():
        sys.exit(f"--pular-build pedido, mas nao ha build em {DIST}")

    pacote = empacotar()

    cliente = vps.connect()
    try:
        print("=== upload ===")
        vps.put(cliente, str(pacote), "/root/iara-web.tar.gz")

        print("=== configurando o nginx ===")
        # CRLF em script de shell vira "bad interpreter" e erro de sintaxe
        # em heredoc. O arquivo pode ter sido editado no Windows.
        script = PASSO.read_text(encoding="utf-8").replace("\r\n", "\n")
        remoto = "/tmp/_iara_web_step.sh"
        sftp = cliente.open_sftp()
        with sftp.open(remoto, "w") as fh:
            fh.write(script)
        sftp.close()
        return vps.run(cliente, f"bash {remoto} {args.dominio}".strip())
    finally:
        cliente.close()


if __name__ == "__main__":
    raise SystemExit(main())
