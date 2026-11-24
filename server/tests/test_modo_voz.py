"""Testes do modo so' de voz.

O que esta coberto aqui e' exatamente o que, estando errado, produz os dois
defeitos mais caros deste modo:

  1. `publishes_room_audio` voltando True. Nos motores com video e' o avatar
     quem leva a voz para a sala, e por isso a AgentSession fica proibida de
     publicar o audio dela. Sem avatar e com essa propriedade errada ninguem
     publica nada: a IARA fica muda e nada no log acusa.

  2. O motor pedido nao chegando ao worker certo. O token server escolhe o
     motor escolhendo para quem despachar. Se `voz` cair no worker padrao, a
     conversa acontece com avatar de video - ou seja, o modo barato cobra o
     preco do caro, calado.

Rodam sem rede e sem LiveKit:

    python tests/test_modo_voz.py
"""

from __future__ import annotations

import asyncio
import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

_tmp = tempfile.mkdtemp(prefix="iara-voz-")

# Credenciais de mentira: nada sai para a rede. AccessToken so' assina um JWT
# e para isso qualquer segredo serve.
os.environ["LIVEKIT_URL"] = "wss://exemplo.livekit.cloud"
os.environ["LIVEKIT_API_KEY"] = "chave-de-teste"
os.environ["LIVEKIT_API_SECRET"] = "segredo-de-teste-com-mais-de-32-bytes"
os.environ["TOKEN_SERVER_SHARED_SECRET"] = "chave-do-nginx"
os.environ["N8N_WEBHOOK_URL"] = "http://127.0.0.1:1/naousado"
os.environ["ACCESS_CODES_PATH"] = str(Path(_tmp) / "codigos.json")
os.environ["ACCESS_CODES_REQUIRED"] = "1"
os.environ["SESSION_MAX_MINUTES"] = "20"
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


def testar_motor() -> None:
    from agent.avatar import ENGINES, AvatarEngine, AvatarEngineError, create_avatar_engine
    from agent.avatar.voz import SemAvatar

    print("\n=== o motor de voz ===")
    checa("voz" in ENGINES, "'voz' esta na lista de motores aceitos")

    motor = create_avatar_engine("voz")
    checa(isinstance(motor, SemAvatar), "a fabrica devolve o motor sem avatar")
    checa(motor.name == "voz", "o nome e' 'voz', e e' ele que vai para as metricas")

    # A propriedade que decide se a IARA fala. Ver o cabecalho do arquivo.
    checa(
        motor.publishes_room_audio is False,
        "nao publica audio pelo avatar, entao a sessao publica o dela",
    )
    checa(motor.publishes_video is False, "nao publica video")

    # Variacoes de grafia: o valor chega de um pedido HTTP, nao de constante.
    for grafia in ("VOZ", " voz ", "Voz"):
        checa(
            create_avatar_engine(grafia).name == "voz",
            f"aceita a grafia {grafia!r}",
        )

    try:
        create_avatar_engine("avatar-que-nao-existe")
        checa(False, "motor desconhecido deveria ser recusado")
    except AvatarEngineError:
        checa(True, "motor desconhecido continua sendo recusado")

    # O padrao do contrato nao pode ter mudado junto: quem nao diz nada
    # continua sendo um motor com video e com audio proprio.
    class MotorQualquer(AvatarEngine):
        name = "qualquer"

        async def start(self, session: object, room: object) -> None:
            return None

        async def aclose(self) -> None:
            return None

        async def health(self, deep: bool = False) -> object:
            return None

    padrao = MotorQualquer()
    checa(padrao.publishes_room_audio is True, "o padrao do contrato segue com audio")
    checa(padrao.publishes_video is True, "o padrao do contrato segue com video")

    print("\n=== ciclo de vida, que nao pode exigir nada ===")

    async def ciclo() -> tuple[object, None]:
        m = create_avatar_engine("voz")
        # Sem chave, sem id, sem plugin e sem arquivo de modelo. Se algum dia
        # alguem puser uma dependencia aqui, este teste quebra antes do deploy.
        saude = await m.health(deep=True)
        await m.start(session=object(), room=object())
        return saude, await m.aclose()

    saude, fechou = asyncio.run(ciclo())
    checa(getattr(saude, "ok", False) is True, "saude ok sem nenhuma configuracao")
    checa(getattr(saude, "engine", "") == "voz", "a saude se identifica como voz")
    checa(fechou is None, "start e aclose funcionam sem avatar nenhum")


def testar_roteamento() -> None:
    from agent.config import settings
    from token_server.main import _agente_do_motor

    print("\n=== para qual worker o pedido vai ===")

    checa(
        _agente_do_motor("voz") == settings.agent_name_voz,
        "o motor 'voz' vai para o worker de voz",
    )
    checa(
        _agente_do_motor("bithuman") == settings.agent_name_bithuman,
        "o bitHuman continua indo para o worker dele",
    )
    checa(
        _agente_do_motor("") == settings.agent_name,
        "sem motor pedido, vai para o padrao",
    )
    checa(
        _agente_do_motor("inventado") == settings.agent_name,
        "motor desconhecido vai para o padrao, nao para o vazio",
    )
    for grafia in ("VOZ", " voz "):
        checa(
            _agente_do_motor(grafia) == settings.agent_name_voz,
            f"roteia a grafia {grafia!r}",
        )

    # Worker de voz desligado: tem de cair no padrao, e nao num nome vazio.
    # Nome vazio despacharia para ninguem e deixaria a pessoa numa sala so'.
    # `Settings` e' um dataclass congelado, de proposito: configuracao nao
    # deve mudar depois do boot. Para o teste, object.__setattr__ e' o unico
    # caminho, e usar o caminho torto aqui e' melhor do que destravar a classe
    # inteira so' para um teste poder mexer nela.
    original = settings.agent_name_voz
    try:
        object.__setattr__(settings, "agent_name_voz", "")
        checa(
            _agente_do_motor("voz") == settings.agent_name,
            "worker de voz desligado cai no padrao, nunca em nome vazio",
        )
    finally:
        object.__setattr__(settings, "agent_name_voz", original)


def testar_caminho_http() -> None:
    """O modo precisa atravessar o HTTP ate o despacho.

    Nao basta a fabrica e o roteamento estarem certos: se o campo nao for lido
    do corpo do pedido, tudo funciona isolado e nada funciona junto.
    """
    from fastapi.testclient import TestClient

    from token_server import main as srv

    print("\n=== o modo atravessa o pedido HTTP ===")

    asyncio.run(srv.codigos.criar(codigo="VOZTESTE", empresa="Teste", teto_minutos=None))

    despachos: list[dict] = []

    async def espiao(room: str, motor: str = "", dados: dict | None = None) -> None:
        despachos.append({"room": room, "motor": motor, "dados": dados or {}})

    original = srv.dispatch_agent
    srv.dispatch_agent = espiao  # type: ignore[assignment]
    try:
        cliente = TestClient(srv.app)
        resposta = cliente.post(
            "/web/session",
            headers={"x-api-key": "chave-do-nginx"},
            json={
                "telefone": "66996732359",
                "nome": "Maria",
                "access_code": "VOZTESTE",
                "avatar_engine": "voz",
            },
        )
        checa(resposta.status_code == 200, f"sessao de voz aceita (status {resposta.status_code})")
        checa(len(despachos) == 1, "despachou uma vez")
        if despachos:
            checa(despachos[0]["motor"] == "voz", "o motor pedido chegou ao despacho")
            # A identidade da pessoa nao pode ser perdida no caminho novo: o
            # fluxo do n8n procura a pessoa pelo telefone a cada mensagem.
            checa(
                despachos[0]["dados"].get("telefone") == "66996732359",
                "o telefone continua indo junto no modo de voz",
            )

        # O caminho de video nao pode ter mudado de comportamento. Telefone
        # DIFERENTE de proposito: o freio recusa dois inicios do mesmo numero
        # em menos de vinte segundos, e com razao - essa recusa e' uma das
        # trancas de custo, nao um estorvo do teste.
        despachos.clear()
        resposta = cliente.post(
            "/web/session",
            headers={"x-api-key": "chave-do-nginx"},
            json={"telefone": "11988887777", "access_code": "VOZTESTE"},
        )
        checa(resposta.status_code == 200, "sessao sem motor pedido continua aceita")
        if despachos:
            checa(despachos[0]["motor"] == "", "sem motor pedido, o despacho segue vazio")
    finally:
        srv.dispatch_agent = original  # type: ignore[assignment]


def main() -> int:
    testar_motor()
    testar_roteamento()
    testar_caminho_http()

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
