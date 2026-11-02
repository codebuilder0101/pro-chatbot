"""Testes da entrada pela web: /web/session e o freio de abuso.

Por que este caminho merece teste proprio: ele e' o unico que abre sessao
paga sem conta e sem senha. A chave do header e' posta pelo nginx, entao
quem chega nele e' qualquer visitante do site. O que separa um visitante
de uma conta de avatar queimada e' o codigo de acesso e o freio daqui.

O teste sobe o app de verdade com TestClient e troca apenas o despacho do
agente, que e' a unica parte que falaria com o LiveKit. Assim a reserva de
minutos, a normalizacao do telefone e os codigos de status sao os de
producao, nao imitacao.

    python tests/test_web_session.py
"""

from __future__ import annotations

import asyncio
import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

_tmp = tempfile.mkdtemp(prefix="iara-web-")

# Credenciais de mentira: nada sai para a rede. A AccessToken so' assina um
# JWT, e para isso qualquer segredo serve.
os.environ["LIVEKIT_URL"] = "wss://exemplo.livekit.cloud"
os.environ["LIVEKIT_API_KEY"] = "chave-de-teste"
os.environ["LIVEKIT_API_SECRET"] = "segredo-de-teste-com-mais-de-32-bytes"
os.environ["TOKEN_SERVER_SHARED_SECRET"] = "chave-do-nginx"
os.environ["N8N_WEBHOOK_URL"] = "http://127.0.0.1:1/naousado"
os.environ["ACCESS_CODES_PATH"] = str(Path(_tmp) / "codigos.json")
os.environ["ACCESS_CODES_REQUIRED"] = "1"
os.environ["SESSION_MAX_MINUTES"] = "20"
# Sem banco: a web nao usa conta, e assim o teste nao precisa de Postgres.
os.environ.pop("DATABASE_URL", None)

_ok = 0
_falhas: list[str] = []


def checa(cond: bool, titulo: str) -> None:
    global _ok
    if cond:
        _ok += 1
        print(f"  ok      {titulo}")
    else:
        _falhas.append(titulo)
        print(f"  FALHOU  {titulo}")


def main() -> int:
    from fastapi.testclient import TestClient

    from token_server import main as srv
    from token_server.limites import FreioDeSessoes, LimiteExcedido

    # -- o despacho e' a unica coisa trocada -------------------------------
    despachos: list[tuple[str, str, dict]] = []

    async def dispatch_falso(room: str, motor: str = "", dados: dict | None = None) -> None:
        despachos.append((room, motor, dados or {}))

    srv.dispatch_agent = dispatch_falso

    # Um codigo com saldo, criado pelo registro de verdade.
    asyncio.run(
        srv.codigos.criar(empresa="Empresa Teste", codigo="TESTE123", teto_minutos=1000)
    )

    cliente = TestClient(srv.app)
    CHAVE = {"x-api-key": "chave-do-nginx"}

    def novo_freio() -> None:
        """Zera o freio entre casos, senao o primeiro trava os seguintes."""
        srv.freio = FreioDeSessoes()

    # -- autenticacao do endpoint -----------------------------------------
    print("=== chave do header ===")
    r = cliente.post(
        "/web/session", json={"telefone": "11987654321", "access_code": "TESTE123"}
    )
    checa(r.status_code == 401, f"sem x-api-key da 401 (deu {r.status_code})")

    r = cliente.post(
        "/web/session",
        headers={"x-api-key": "errada"},
        json={"telefone": "11987654321", "access_code": "TESTE123"},
    )
    checa(r.status_code == 401, f"chave errada da 401 (deu {r.status_code})")

    # -- telefone ----------------------------------------------------------
    print("\n=== telefone ===")
    novo_freio()
    r = cliente.post(
        "/web/session", headers=CHAVE, json={"telefone": "119876", "access_code": "TESTE123"}
    )
    checa(r.status_code == 422, f"telefone curto da 422 (deu {r.status_code})")
    checa("DDD" in r.text, "a mensagem pede o DDD")

    novo_freio()
    r = cliente.post(
        "/web/session",
        headers=CHAVE,
        json={"telefone": "abcdefghijk", "access_code": "TESTE123"},
    )
    checa(r.status_code == 422, "telefone sem digito nenhum da 422")

    # -- caminho feliz -----------------------------------------------------
    print("\n=== sessao criada ===")
    novo_freio()
    despachos.clear()
    r = cliente.post(
        "/web/session",
        headers=CHAVE,
        json={
            "telefone": "+55 (11) 98765-4321",
            "nome": "Ana Maria",
            "access_code": "teste-123",  # grafia diferente de proposito
        },
    )
    checa(r.status_code == 200, f"pedido valido da 200 (deu {r.status_code}: {r.text[:120]})")
    corpo = r.json() if r.status_code == 200 else {}
    checa(bool(corpo.get("token")), "devolve token")
    checa(corpo.get("room", "").startswith("session-"), "devolve nome de sala")
    checa(corpo.get("livekit_url") == "wss://exemplo.livekit.cloud", "devolve a url do livekit")
    checa(corpo.get("expires_in_s", 0) > 0, "devolve validade")

    checa(len(despachos) == 1, "despachou o agente uma vez")
    if despachos:
        _, _, dados = despachos[0]
        # A normalizacao e' o ponto: o n8n do cliente filtra por igualdade
        # exata, entao a grafia bonita nao pode chegar la'.
        checa(
            dados.get("telefone") == "5511987654321",
            f"telefone normalizado ({dados.get('telefone')})",
        )
        checa(dados.get("nome") == "Ana Maria", "nome vai na metadata")
        checa(dados.get("codigo_acesso") == "TESTE123", "codigo normalizado na metadata")
        checa(dados.get("empresa") == "Empresa Teste", "empresa resolvida pelo codigo")

    # -- identidade nao vaza o telefone ------------------------------------
    print("\n=== identidade na sala ===")
    ident = srv._identidade_web("5511987654321")
    checa(ident.startswith("web-"), f"identidade com prefixo web ({ident})")
    checa("987654321" not in ident, "o telefone nao aparece na identidade")
    checa(ident == srv._identidade_web("5511987654321"), "identidade estavel para o mesmo numero")
    checa(ident != srv._identidade_web("5511987654322"), "numeros diferentes, identidades diferentes")

    # -- codigo de acesso --------------------------------------------------
    print("\n=== codigo de acesso ===")
    novo_freio()
    r = cliente.post(
        "/web/session",
        headers=CHAVE,
        json={"telefone": "11912345678", "access_code": "NAOEXISTE"},
    )
    checa(r.status_code == 403, f"codigo desconhecido da 403 (deu {r.status_code})")

    novo_freio()
    r = cliente.post("/web/session", headers=CHAVE, json={"telefone": "11912345679"})
    checa(r.status_code == 403, "sem codigo nenhum da 403")

    # Recusa nao pode ter despachado agente nem aberto sala.
    novo_freio()
    despachos.clear()
    cliente.post(
        "/web/session",
        headers=CHAVE,
        json={"telefone": "11912345670", "access_code": "NAOEXISTE"},
    )
    checa(not despachos, "codigo recusado nao despacha agente")

    # -- freio -------------------------------------------------------------
    print("\n=== freio: dois cliques seguidos ===")
    novo_freio()
    tel = {"telefone": "11988887777", "access_code": "TESTE123"}
    r1 = cliente.post("/web/session", headers=CHAVE, json=tel)
    r2 = cliente.post("/web/session", headers=CHAVE, json=tel)
    checa(r1.status_code == 200, "primeiro pedido passa")
    checa(r2.status_code == 429, f"segundo pedido imediato da 429 (deu {r2.status_code})")
    checa("Retry-After" in r2.headers, "manda Retry-After")

    # Outro telefone nao e' punido pelo clique duplo do vizinho.
    r3 = cliente.post(
        "/web/session", headers=CHAVE, json={"telefone": "11977776666", "access_code": "TESTE123"}
    )
    checa(r3.status_code == 200, "telefone diferente passa")

    print("\n=== freio: unidade ===")
    f = FreioDeSessoes(intervalo_s=0, por_hora=3, por_hora_ip=100)
    f.registrar("111")
    f.registrar("111")
    f.registrar("111")
    try:
        f.registrar("111")
        checa(False, "quarto inicio na hora e' recusado")
    except LimiteExcedido as exc:
        checa(True, "quarto inicio na hora e' recusado")
        checa(exc.espera_s >= 1, "informa quanto esperar")

    # A recusa nao pode contar: senao cada tentativa empurraria a liberacao
    # para mais longe e a pessoa nunca sairia do castigo.
    f2 = FreioDeSessoes(intervalo_s=30, por_hora=2, por_hora_ip=100)
    f2.registrar("222")
    for _ in range(5):
        try:
            f2.registrar("222")
        except LimiteExcedido:
            pass
    checa(len(f2._historico.get("tel:222", [])) == 1, "pedido recusado nao conta no historico")

    # Teto por rede, com telefones diferentes.
    f3 = FreioDeSessoes(intervalo_s=0, por_hora=1000, por_hora_ip=2)
    f3.registrar("1", "10.0.0.1")
    f3.registrar("2", "10.0.0.1")
    try:
        f3.registrar("3", "10.0.0.1")
        checa(False, "teto por rede recusa o terceiro")
    except LimiteExcedido:
        checa(True, "teto por rede recusa o terceiro")
    f3.registrar("4", "10.0.0.2")
    checa(True, "outra rede nao e' afetada")

    # Sem telefone nem ip o freio nao deve explodir: ele e' uma tranca
    # extra, nao a tranca principal.
    FreioDeSessoes().registrar("", "")
    checa(True, "chamada vazia nao quebra")

    print()
    total = _ok + len(_falhas)
    if _falhas:
        print(f"{_ok}/{total} passaram. FALHAS:")
        for x in _falhas:
            print("  -", x)
        return 1
    print(f"{_ok}/{total} passaram")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
