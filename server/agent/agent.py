"""Entrypoint do agente LiveKit da IARA.

Executar:
    python -m agent.agent dev        # desenvolvimento, recarrega ao salvar
    python -m agent.agent start      # producao

O agente entra na mesma sala que o app, escuta o microfone do usuario, manda
o texto ao fluxo do n8n, e entrega a resposta ao TTS e ao motor de avatar.
Quem publica video e audio na sala e o motor de avatar, nao o agente.

O raciocinio nao mora aqui. O agente e' encanamento: ouvido, boca e rosto.
O cerebro clinico e' o workflow do n8n.

API conferida em 2026-09-04 contra livekit-agents 1.7.1: AgentServer +
@server.rtc_session + session.start(room_options=room_io.RoomOptions(...)),
`llm` opcional na AgentSession e `llm_node` aceitando `str`/`FlushSentinel`.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time

from livekit import agents
from livekit.agents import AgentServer, JobContext, room_io

from .avatar import create_avatar_engine
from .config import settings
from .metrics import AvatarVideoProbe, TurnMetricsRecorder, safe_on
from .n8n import BrainError, N8nBrain
from .pipeline import IaraAgent, build_session

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
logger = logging.getLogger("iara.agent")

server = AgentServer(
    host=settings.agent_http_host,
    port=settings.agent_http_port,
)


# Teto para uma fala continua da IARA. Medido nas sessoes reais: a maior
# resposta do n8n tinha 2781 caracteres, cerca de 3 minutos de fala. Acima
# disto "ela esta falando" nao descreve mais uma fala, descreve um estado
# preso, e o cronometro de silencio precisa voltar a correr.
FALA_CONTINUA_MAXIMA_S = 240

# Carencia antes de encerrar quando o ultimo humano sai da sala. Maior que a
# reconexao do cliente, que no navegador tenta em 1 s, 3 s e 7 s criando uma
# Room nova a cada tentativa, e curta o suficiente para o acerto de minutos
# ficar perto da conversa de verdade.
CARENCIA_SEM_HUMANO_S = 45

# O avatar tambem entra na sala como participante, com kind AGENT. Sem o
# filtro, a sala nunca parece vazia.
_KIND_AGENTE = 4


class SessionLimits:
    """Encerra a sessao por tempo total ou por silencio.

    Motivo pratico: renderizacao de avatar e cobrada por minuto e continua
    correndo com o avatar calado. Uma sessao esquecida aberta e prejuizo puro.
    """

    def __init__(
        self,
        ctx: JobContext,
        max_minutes: int,
        silence_timeout_s: int,
        fala_maxima_s: int = FALA_CONTINUA_MAXIMA_S,
    ):
        self._ctx = ctx
        self._max_seconds = max_minutes * 60
        self._silence_timeout = silence_timeout_s
        self._fala_maxima = fala_maxima_s
        self._last_activity = time.monotonic()
        self._started = time.monotonic()
        self._task: asyncio.Task | None = None
        self._agente_falando = False
        self._fala_desde: float | None = None
        self._avisou_fala_presa = False
        self.reason: str | None = None

    def touch(self) -> None:
        self._last_activity = time.monotonic()

    def marcar_fala_do_agente(self, falando: bool) -> None:
        """Liga e desliga a contagem de silencio enquanto a IARA fala.

        Nao basta zerar o cronometro quando o estado muda: `agent_state_changed`
        dispara na transicao, e uma resposta longa fica minutos sem transicao
        nenhuma. Enquanto ela fala, o silencio do usuario e' so' educacao, e
        contar isso derrubava a sessao no meio da frase.
        """
        agora = time.monotonic()
        # A janela so' comeca na transicao para falando. Um "speaking" repetido
        # nao pode empurrar o teto para frente, senao o teto nao existe.
        if falando and not self._agente_falando:
            self._fala_desde = agora
            self._avisou_fala_presa = False
        elif not falando:
            self._fala_desde = None
        self._agente_falando = falando
        self._last_activity = agora

    def _fala_presa(self, agora: float) -> bool:
        """Ela "esta falando" ha mais tempo do que qualquer fala real leva?"""
        if self._fala_desde is None or self._fala_maxima <= 0:
            return False
        if agora - self._fala_desde < self._fala_maxima:
            return False
        if not self._avisou_fala_presa:
            self._avisou_fala_presa = True
            logger.warning(
                "estado falando preso ha %.0fs; o cronometro de silencio volta a correr",
                agora - self._fala_desde,
            )
        return True

    def minutos_decorridos(self) -> float:
        """Quanto a sessao durou, em minutos. Serve para acertar a reserva."""
        return (time.monotonic() - self._started) / 60.0

    def start(self) -> None:
        self._task = asyncio.create_task(self._watch())

    def finish_now(self, reason: str) -> None:
        """Encerramento pedido pelo proprio fluxo do n8n."""
        if self.reason is None:
            self.reason = reason
        self._ctx.shutdown(reason=reason)

    async def _watch(self) -> None:
        try:
            while True:
                await asyncio.sleep(1.0)
                now = time.monotonic()

                if self._max_seconds and now - self._started >= self._max_seconds:
                    self.reason = "tempo_maximo"
                    break

                # Enquanto a IARA fala, o usuario esta ouvindo, nao calado.
                # Contar esse tempo como silencio derrubava a sessao no meio de
                # uma resposta longa.
                #
                # Mas a suspensao e' por tempo limitado, e isto corrige um
                # defeito achado em 02/11/2026: quando o cliente fecha a aba, a
                # conexao do avatar morre e o evento de "parou de falar" nunca
                # chega. O estado ficava preso em falando, o cronometro de
                # silencio era zerado a cada segundo para sempre, e a sessao so'
                # terminava no teto de 20 minutos. O acerto debitava 20 minutos
                # do codigo da empresa por uma conversa de 2.
                if self._agente_falando and not self._fala_presa(now):
                    self._last_activity = now
                    continue

                if (
                    self._silence_timeout
                    and now - self._last_activity >= self._silence_timeout
                ):
                    self.reason = "silencio"
                    break
        except asyncio.CancelledError:
            return

        logger.info("encerrando sessao motivo=%s", self.reason)
        self._ctx.shutdown(reason=self.reason or "limite")

    async def aclose(self) -> None:
        if self._task is not None:
            self._task.cancel()
            self._task = None


def humanos_na_sala(room: object) -> int:
    """Conta os participantes de carne e osso.

    O avatar entra na sala como participante, com kind AGENT, e o agente em si
    e' o participante local, fora de remote_participants. Sem o filtro a sala
    nunca parece vazia.

    Erro de leitura devolve 1 de proposito: na duvida, considerar que ha gente
    na sala. Encerrar por engano custa uma conversa; nao encerrar custa alguns
    minutos.
    """
    # Atributo ausente e dicionario vazio nao sao a mesma coisa: o primeiro
    # quer dizer que o SDK mudou de forma e nao sabemos ler a sala, o segundo
    # quer dizer que a sala esta' vazia de verdade. So' o segundo encerra.
    participantes = getattr(room, "remote_participants", None)
    if participantes is None:
        return 1
    try:
        participantes = list(participantes.values())
    except Exception:  # pragma: no cover - defensivo
        return 1

    total = 0
    for p in participantes:
        try:
            if int(getattr(p, "kind", 0) or 0) == _KIND_AGENTE:
                continue
        except (TypeError, ValueError):  # pragma: no cover - kind exotico
            pass
        total += 1
    return total


class VigiaDePresenca:
    """Encerra a sessao quando o ultimo humano sai e nao volta.

    Fechar a aba, ou matar o app, nao avisa ninguem no servidor. Antes disto a
    sessao abandonada so' terminava no teto de 20 minutos, e o acerto debitava
    os 20 do codigo da empresa.

    A carencia existe porque sair e cair da rede sao a mesma coisa vistas de
    ca'. O cliente web reconecta criando uma Room nova, o que chega aqui como
    um participante novo; enquanto a carencia nao vence, ele e' bem-vindo de
    volta e nada e' encerrado.
    """

    def __init__(
        self,
        room: object,
        limits: SessionLimits,
        carencia_s: int = CARENCIA_SEM_HUMANO_S,
    ) -> None:
        self._room = room
        self._limits = limits
        self._carencia = carencia_s
        self._tarefa: asyncio.Task | None = None

    def start(self) -> None:
        safe_on(self._room, "participant_disconnected", lambda _p: self.reavaliar())
        safe_on(self._room, "participant_connected", lambda _p: self.reavaliar())

    def reavaliar(self) -> None:
        if humanos_na_sala(self._room) > 0:
            self._cancelar()
            return
        if self._tarefa is None or self._tarefa.done():
            self._tarefa = asyncio.create_task(self._esperar_e_encerrar())

    def _cancelar(self) -> None:
        if self._tarefa is not None and not self._tarefa.done():
            self._tarefa.cancel()
            logger.info("alguem voltou para a sala; encerramento cancelado")
        self._tarefa = None

    async def _esperar_e_encerrar(self) -> None:
        logger.info(
            "sala sem humanos; encerrando em %ss se ninguem voltar", self._carencia
        )
        try:
            await asyncio.sleep(self._carencia)
        except asyncio.CancelledError:
            return
        # Confere de novo: a carencia inteira passou, mas o estado da sala e'
        # que decide, nao o cronometro.
        if humanos_na_sala(self._room) > 0:
            return
        logger.info("sala vazia depois da carencia; encerrando a sessao")
        self._limits.finish_now("usuario_saiu")

    async def aclose(self) -> None:
        self._cancelar()


async def relatar_fim_de_sessao(room_name: str, minutos: float) -> None:
    """Avisa o token server quanto a conversa durou, para acertar os minutos.

    O token server reserva o pior caso (SESSION_MAX_MINUTES) ao emitir o
    token, porque ele nao tem como saber quando a conversa acaba. Este aviso
    devolve a diferenca.

    Falhar aqui nao pode derrubar o encerramento: no pior caso a reserva
    continua debitada, que e' o lado seguro de errar.
    """
    base = settings.token_server_internal_url.strip().rstrip("/")
    if not base or not settings.token_server_shared_secret:
        return

    try:
        import aiohttp

        async with aiohttp.ClientSession() as http:
            async with http.post(
                f"{base}/session-ended",
                json={"room": room_name, "minutos": round(minutos, 2)},
                headers={"x-api-key": settings.token_server_shared_secret},
                timeout=aiohttp.ClientTimeout(total=10),
            ) as r:
                if r.status != 200:
                    logger.warning(
                        "token server recusou o fim da sessao: %s %s",
                        r.status, (await r.text())[:200],
                    )
                else:
                    logger.info(
                        "fim de sessao informado room=%s minutos=%.1f", room_name, minutos
                    )
    except Exception:  # pragma: no cover - rede
        logger.exception("falha ao informar o fim da sessao %s", room_name)


def _dados_da_sessao(ctx: JobContext) -> dict:
    """Le o que o token server anexou ao job: telefone, nome, empresa.

    E' o unico canal entre o token server e o agente. O agente nunca fala com
    o app; ele so' recebe o job que o LiveKit despacha. Metadata ausente ou
    malformada nao pode derrubar a sessao, entao cai em dicionario vazio e a
    conversa segue sem identidade, como era antes.
    """
    bruto = getattr(getattr(ctx, "job", None), "metadata", "") or ""
    if not bruto:
        return {}
    try:
        dados = json.loads(bruto)
        return dados if isinstance(dados, dict) else {}
    except (ValueError, TypeError):
        logger.warning("metadata do job ilegivel: %r", bruto[:120])
        return {}


def _first_participant_identity(room: object) -> str:
    try:
        participants = getattr(room, "remote_participants", {}) or {}
        for participant in participants.values():
            identity = getattr(participant, "identity", "")
            if identity:
                return str(identity)
    except Exception:  # pragma: no cover
        pass
    return ""


@server.rtc_session(agent_name=settings.agent_name)
async def iara_session(ctx: JobContext) -> None:
    room_name = getattr(ctx.room, "name", "?")
    engine = create_avatar_engine()
    logger.info("sessao iniciando room=%s engine=%s", room_name, engine.name)

    settings.require("n8n_webhook_url")

    recorder = TurnMetricsRecorder(
        room=room_name,
        engine=engine.name,
        log_path=settings.metrics_log_path or None,
    )
    limits = SessionLimits(
        ctx,
        max_minutes=settings.session_max_minutes,
        silence_timeout_s=settings.session_silence_timeout_s,
    )
    probe: AvatarVideoProbe | None = None

    # O session_id e' o nome da sala. E' unico por conversa e o n8n pode usa-lo
    # como chave de memoria do fluxo sem precisar inventar identificador.
    dados = _dados_da_sessao(ctx)
    brain = N8nBrain(
        session_id=room_name,
        user_id=_first_participant_identity(ctx.room),
        telefone=str(dados.get("telefone", "")),
        nome=str(dados.get("nome", "")),
    )
    if dados:
        logger.info(
            "sessao identificada telefone=%s nome=%r empresa=%r",
            # So' os ultimos digitos no log: telefone e' dado pessoal e o log
            # fica em disco no VPS.
            ("..." + str(dados.get("telefone", ""))[-4:]) if dados.get("telefone") else "(sem)",
            dados.get("nome", ""),
            dados.get("empresa", ""),
        )

    session = build_session()
    recorder.attach(session)

    agent = IaraAgent(
        brain,
        on_brain_reply=recorder.mark_brain,
        on_end_session=lambda: limits.finish_now("encerrado_pelo_fluxo"),
    )

    # Qualquer sinal de vida zera o cronometro de silencio.
    safe_on(session, "user_input_transcribed", lambda _ev: limits.touch())
    safe_on(session, "user_state_changed", lambda _ev: limits.touch())

    # A IARA falando tambem conta como sessao viva, e isto NAO e' detalhe.
    # Sem esta linha o cronometro media "tempo sem o usuario falar", e quem
    # escuta em silencio uma resposta longa era punido por isso: uma resposta
    # de 1400 caracteres leva uns 90 s para ser falada, exatamente o
    # SESSION_SILENCE_TIMEOUT_S, e a sessao morria no meio da frase.
    #
    # Medido em 15/10/2026 nas sessoes reais: 10% das respostas do n8n passam
    # de 800 caracteres, a maior tinha 2781, cerca de 3 minutos de fala, e
    # TODAS as 18 sessoes terminaram por silencio, nenhuma pelo usuario.
    def _estado_da_iara(ev: object) -> None:
        estado = str(getattr(ev, "new_state", "") or "")
        limits.marcar_fala_do_agente(estado == "speaking")

    safe_on(session, "agent_state_changed", _estado_da_iara)
    safe_on(session, "conversation_item_added", lambda _ev: limits.touch())

    # No modo so' de voz nao existe primeiro quadro para medir, e a sonda
    # ficaria pendurada esperando uma faixa de video que nunca vem.
    if settings.measure_avatar_video and engine.publishes_video:
        probe = AvatarVideoProbe(ctx.room, recorder)
        probe.start()

    # Quem fecha a aba nao avisa; e' a sala que conta.
    presenca = VigiaDePresenca(ctx.room, limits)
    presenca.start()

    async def teardown() -> None:
        recorder.flush()
        logger.info(
            "session_summary %s",
            json.dumps(
                {**recorder.summary(), "motivo": limits.reason or "usuario"},
                ensure_ascii=False,
            ),
        )
        await limits.aclose()
        await presenca.aclose()
        if probe is not None:
            await probe.aclose()
        await brain.aclose()
        await engine.aclose()
        await relatar_fim_de_sessao(room_name, limits.minutos_decorridos())

    ctx.add_shutdown_callback(teardown)

    # O avatar precisa entrar na sala antes de session.start(): e ele quem
    # assume a saida de audio da sessao. Invertendo a ordem, o agente publica
    # a propria voz e o usuario ouve o audio duas vezes, fora de sincronia.
    await engine.start(session, room=ctx.room)

    await session.start(
        room=ctx.room,
        agent=agent,
        room_options=room_io.RoomOptions(
            # o motor de avatar ja publica o audio junto com o video
            audio_output=not engine.publishes_room_audio,
        ),
    )

    limits.start()

    await wait_for_app_ready(ctx.room)
    await _greet(session, brain)


APP_READY_ATTRIBUTE = "app.avatar_ready"


async def wait_for_app_ready(room: object, timeout_s: float = 8.0) -> bool:
    """Espera o app avisar que ja esta recebendo o video do avatar.

    Sem isto o agente comeca a falar antes de o app assinar as faixas e o
    comeco da frase se perde - o usuario ouve a saudacao pela metade. Medido:
    a fala comecava ate 3,7 s antes da assinatura das faixas.

    E um handshake, nao um atraso fixo: em rede boa sai na hora, em rede ruim
    espera o necessario. Se o sinal nao vier dentro do timeout, fala assim
    mesmo - melhor uma saudacao cortada do que silencio.

    Vale para o modo so' de voz tambem, e e' por isso que a espera nao e'
    pulada quando nao ha video: o problema nunca foi a imagem, foi a assinatura
    das faixas. Sem video, o cliente manda o mesmo atributo quando assina o
    AUDIO do agente. Cliente antigo, que so' sinaliza com video, cai no timeout
    e fala depois dele.
    """
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        try:
            for participant in (getattr(room, "remote_participants", {}) or {}).values():
                attrs = getattr(participant, "attributes", {}) or {}
                if attrs.get(APP_READY_ATTRIBUTE):
                    return True
        except Exception:  # pragma: no cover
            pass
        await asyncio.sleep(0.1)

    logger.warning(
        "app nao sinalizou prontidao em %.1fs; falando assim mesmo", timeout_s
    )
    return False


async def _greet(session: object, brain: N8nBrain) -> None:
    """Primeira fala da sessao.

    `local` fala uma linha fixa na hora. `n8n` pede a abertura ao fluxo, o que
    faz sentido quando o roteiro clinico define como a conversa comeca - ao
    custo de uma ida ao n8n antes da primeira palavra.
    """
    if settings.greeting_mode == "n8n":
        try:
            reply = await brain.ask(settings.n8n_start_event)
            session.say(reply.text)  # type: ignore[attr-defined]
            return
        except BrainError as exc:
            logger.error("n8n falhou na saudacao, usando a local: %s", exc)

    session.say(settings.greeting_text)  # type: ignore[attr-defined]


if __name__ == "__main__":
    agents.cli.run_app(server)
