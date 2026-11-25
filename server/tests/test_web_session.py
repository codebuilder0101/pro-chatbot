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

    # -- a referencia da recusa -------------------------------------------
    #
    # A mensagem na tela nao pode dizer QUAL das cinco causas foi, senao
    # quem adivinha codigo descobre quais existem. Mas ela tem de levar algo
    # que permita descobrir depois, pelo print que o cliente manda. Esse algo
    # e' a referencia, que vai na tela e no log junto do motivo real.
    print("\n=== referencia da recusa ===")

    import logging
    import re

    class Captura(logging.Handler):
        def __init__(self) -> None:
            super().__init__()
            self.linhas: list[str] = []

        def emit(self, registro: logging.LogRecord) -> None:
            self.linhas.append(registro.getMessage())

    captura = Captura()
    logging.getLogger("iara.token").addHandler(captura)

    # Quatro codigos, cada um reprovado por um motivo diferente.
    asyncio.run(srv.codigos.criar(empresa="Desativada", codigo="DESATIV2", teto_minutos=100))
    asyncio.run(srv.codigos.alterar("DESATIV2", ativo=False))
    asyncio.run(srv.codigos.criar(empresa="Vencida", codigo="VENCIDO2", teto_minutos=100))
    asyncio.run(srv.codigos.alterar("VENCIDO2", validade="2020-01-01"))
    # Teto de 20 e' exatamente uma sessao: a primeira passa, a segunda nao.
    asyncio.run(srv.codigos.criar(empresa="No teto", codigo="NOTETO22", teto_minutos=20))

    def pedir(codigo: str | None, telefone: str) -> tuple[int, str]:
        novo_freio()
        corpo: dict[str, str] = {"telefone": telefone}
        if codigo is not None:
            corpo["access_code"] = codigo
        resposta = cliente.post("/web/session", headers=CHAVE, json=corpo)
        return resposta.status_code, resposta.json().get("detail", "")

    # Gasta o teto de NOTETO22 para que o proximo pedido bata no limite.
    pedir("NOTETO22", "11900000001")

    casos = {
        "desconhecido": pedir("NAOEXISTE", "11900000002"),
        "desativado": pedir("DESATIV2", "11900000003"),
        "vencido": pedir("VENCIDO2", "11900000004"),
        "no teto": pedir("NOTETO22", "11900000005"),
    }
    vazio = pedir(None, "11900000006")

    referencias: dict[str, str] = {}
    for nome, (codigo_http, detalhe) in casos.items():
        achado = re.search(r"Referencia ([A-Z0-9]{6})\.$", detalhe)
        checa(codigo_http == 403, f"{nome} da 403 (deu {codigo_http})")
        checa(achado is not None, f"{nome} leva referencia na mensagem ({detalhe!r})")
        if achado:
            referencias[nome] = achado.group(1)

    # O texto antes da referencia tem de ser identico nos quatro, senao a
    # propria mensagem conta qual foi a causa.
    sem_referencia = {
        re.sub(r" Referencia [A-Z0-9]{6}\.$", "", detalhe) for _, detalhe in casos.values()
    }
    checa(len(sem_referencia) == 1, f"os quatro motivos dao a mesma frase ({sem_referencia})")

    # Referencias diferentes a cada recusa: uma repetida casaria a linha
    # errada do log.
    checa(
        len(set(referencias.values())) == len(referencias),
        f"cada recusa tem referencia propria ({referencias})",
    )

    # O alfabeto evita O/0, I/1 e L porque a referencia e' ditada por telefone.
    checa(
        all(not set(r) & set("O0I1L") for r in referencias.values()),
        f"referencia sem caractere ambiguo ({referencias})",
    )

    # Campo em branco nao fala do registro, entao ganha frase propria e nao
    # precisa de referencia: nao ha o que diagnosticar depois.
    checa(vazio[0] == 403, f"codigo em branco da 403 (deu {vazio[0]})")
    checa("Digite o codigo" in vazio[1], f"em branco pede para digitar ({vazio[1]!r})")
    checa("Referencia" not in vazio[1], "em branco nao leva referencia")

    # E o log tem de casar a referencia com o motivo real, que e' o unico
    # ponto de todo este mecanismo.
    for nome, referencia in referencias.items():
        linha = next((l for l in captura.linhas if f"ref={referencia}" in l), "")
        checa(bool(linha), f"referencia de {nome} aparece no log")
        checa("motivo=" in linha, f"log de {nome} diz o motivo real ({linha})")

    logging.getLogger("iara.token").removeHandler(captura)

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
