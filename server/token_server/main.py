"""Token server.

Existe por um motivo unico e inegociavel: um APK e descompilavel. Nenhuma
chave de API pode viver dentro do app. O app so conhece a URL deste servico e
um segredo compartilhado, e recebe de volta um token de sala com escopo
minimo e prazo curto.

Rodar:
    uvicorn token_server.main:app --host 0.0.0.0 --port 8080
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import uuid
from datetime import timedelta

from fastapi import Depends, FastAPI, Header, HTTPException, status
from livekit import api
from pydantic import BaseModel, Field

from agent.avatar import create_avatar_engine
from agent.config import settings

from .codes import CodigoInvalido, RegistroDeCodigos, gerar
from .db import Banco
from .limites import FreioDeSessoes, LimiteExcedido
from .users import ErroDeCadastro, Usuario, Usuarios

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("iara.token")

app = FastAPI(title="IARA token server", version="1.2.0")

_SAFE_IDENTITY = re.compile(r"[^A-Za-z0-9_.:-]")

#: Registro de códigos de acesso. O arquivo é a fonte da verdade.
codigos = RegistroDeCodigos(settings.access_codes_path)

#: Banco de contas. Sem DSN configurado o serviço sobe sem cadastro, o que
#: mantém o modo "só código de acesso" funcionando.
banco = Banco(settings.database_url)
usuarios = Usuarios(banco, dias_de_sessao=settings.session_days)


@app.on_event("startup")
async def _ligar_banco() -> None:
    if not banco.configurado:
        logger.warning("DATABASE_URL ausente: cadastro de usuarios desligado")
        return
    try:
        await banco.conectar()
    except Exception:
        # Subir sem banco e' melhor do que nao subir: o /health denuncia, e
        # quem ja tem codigo de acesso continua conversando.
        logger.exception("falha ao conectar no banco; cadastro ficara indisponivel")


@app.on_event("shutdown")
async def _desligar_banco() -> None:
    await banco.fechar()


class TokenRequest(BaseModel):
    user_id: str = Field(min_length=1, max_length=128)
    display_name: str = Field(default="", max_length=128)
    # Digitado pela pessoa no app, nunca embutido no APK. Opcional no modelo
    # para que a ausencia vire 401 com mensagem clara, e nao 422 do pydantic.
    access_code: str = Field(default="", max_length=64)
    # Qual motor de avatar o app quer: heygen (LiveAvatar) ou bithuman. Vazio
    # usa o padrao do servidor. Existe para o cliente comparar os dois sem
    # precisar de deploy entre um teste e outro.
    avatar_engine: str = Field(default="", max_length=20)
    # Identidade da pessoa na plataforma do cliente. O fluxo n8n dele procura
    # em dados_cliente por telefone e decide plano pago ou gratuito. So' o
    # digito interessa; a normalizacao acontece em _so_digitos.
    telefone: str = Field(default="", max_length=32)


class TokenResponse(BaseModel):
    livekit_url: str
    token: str
    room: str
    expires_in_s: int


def require_shared_secret(x_api_key: str = Header(default="")) -> None:
    """Autenticacao de fase 1: chave estatica no header.

    Na fase 2 quem chama este endpoint passa a ser o n8n, apos identificar o
    usuario pelo WhatsApp, e esta funcao vira a verificacao daquele fluxo.
    Ate la, a chave estatica e o que impede um terceiro de queimar minutos de
    avatar por conta do cliente.
    """
    expected = settings.token_server_shared_secret
    if not expected:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="TOKEN_SERVER_SHARED_SECRET nao configurado no servidor.",
        )
    # comparacao de tamanho constante
    if not _constant_time_eq(x_api_key, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Chave invalida."
        )


def _constant_time_eq(a: str, b: str) -> bool:
    import hmac

    return hmac.compare_digest(a.encode("utf-8"), b.encode("utf-8"))


def require_admin_token(x_admin_token: str = Header(default="")) -> None:
    """Protege a administracao de codigos.

    Estes endpoints nao sao publicados pelo nginx: so' respondem em
    127.0.0.1. O token e' a segunda tranca, para o caso de alguem publicar a
    porta por engano um dia.
    """
    esperado = settings.admin_token
    if not esperado:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="ADMIN_TOKEN nao configurado no servidor.",
        )
    if not _constant_time_eq(x_admin_token, esperado):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Token de admin invalido."
        )


#: Mensagem unica para qualquer recusa que fale do registro de codigos. De
#: proposito: dizer "codigo vencido" em vez de "codigo desconhecido" entrega
#: ao atacante quais codigos existem. O motivo real vai para o log.
#:
#: So' que uma frase para cinco causas diferentes ja' custou dois dias de
#: suporte. O cliente le "invalido ou sem saldo" e nao sabe se errou a
#: digitacao ou se o saldo acabou; do nosso lado, descobrir qual foi exige ler
#: o journal e adivinhar o horario pelo print que ele mandou.
#:
#: Dai a referencia: um codigo curto que aparece na tela E no log, na mesma
#: linha do motivo real. O print do cliente vira diagnostico num grep, e nada
#: sobre o registro vaza para quem esta' tentando adivinhar codigo.
_RECUSA = (
    "Codigo de acesso invalido ou sem saldo. "
    "Confira com quem te passou o codigo."
)

#: `codigo vazio` e' a unica recusa que nao fala do registro: ela so' diz que
#: o campo chegou em branco. Nao entrega pista nenhuma a um atacante, e e' a
#: unica que a pessoa resolve sozinha, entao ganha a propria frase. Sem
#: referencia, porque nao ha o que diagnosticar depois.
_RECUSA_VAZIO = "Digite o codigo de acesso que a sua empresa enviou."

#: Tamanho da referencia. Seis caracteres do alfabeto de `gerar`, que ja' evita
#: O/0, I/1 e L, porque esta referencia e' ditada e redigitada por gente.
_TAMANHO_REFERENCIA = 6


def _recusar_codigo(exc: CodigoInvalido, **contexto: object) -> HTTPException:
    """Registra o motivo real e devolve o 403 que vai para a tela.

    Devolve em vez de levantar para que quem chama use `raise ... from exc` e
    o rastro da excecao original nao se perca.
    """
    detalhes = " ".join(f"{k}={v}" for k, v in contexto.items())

    if exc.motivo == "codigo vazio":
        logger.warning("codigo recusado motivo=%s %s", exc.motivo, detalhes)
        return HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail=_RECUSA_VAZIO
        )

    referencia = gerar(_TAMANHO_REFERENCIA)
    logger.warning(
        "codigo recusado motivo=%s ref=%s %s", exc.motivo, referencia, detalhes
    )
    return HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail=f"{_RECUSA} Referencia {referencia}.",
    )


def _token_do_header(authorization: str) -> str:
    """Extrai o token de `Authorization: Bearer <token>`."""
    partes = (authorization or "").split(None, 1)
    if len(partes) == 2 and partes[0].lower() == "bearer":
        return partes[1].strip()
    return ""


async def _usuario_autenticado(authorization: str) -> Usuario:
    """Exige sessao valida. So' e' chamada quando ha banco ligado."""
    usuario = await usuarios.usuario_da_sessao(_token_do_header(authorization))
    if usuario is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sessao expirada. Entre de novo.",
        )
    return usuario


async def _autorizar(codigo: str, sala: str):
    """Valida o codigo e reserva o pior caso de minutos da sessao."""
    if not settings.access_codes_required:
        # Modo aberto, so' para desenvolvimento local. Em producao fica
        # ligado; o 06_agent_prod.sh recusa subir com isto desligado.
        from .codes import Autorizacao

        return Autorizacao(codigo="(livre)", empresa="(sem codigo)", minutos_reservados=0)

    try:
        return await codigos.autorizar(codigo, sala, settings.session_max_minutes)
    except CodigoInvalido as exc:
        raise _recusar_codigo(exc, sala=sala) from exc
    except (OSError, ValueError) as exc:
        logger.exception("falha ao ler o registro de codigos")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Servico de acesso indisponivel.",
        ) from exc


@app.get("/health")
async def health() -> dict:
    """Readiness: config do LiveKit, do webhook do n8n e do motor de avatar.

    Checagem rasa de proposito: valida configuracao, nao importa plugin. Este
    processo so' emite tokens, e nao pode cair por causa de dependencia de
    avatar - ainda mais porque uma falha nativa mataria o processo inteiro,
    sem passar por except nenhum.
    """
    problems: list[str] = []

    for name in ("livekit_url", "livekit_api_key", "livekit_api_secret"):
        if not getattr(settings, name):
            problems.append(f"{name.upper()} ausente")

    if not settings.n8n_webhook_url:
        problems.append("N8N_WEBHOOK_URL ausente (o cerebro da IARA)")

    try:
        engine_health = await create_avatar_engine().health()
        engine_info = {
            "engine": engine_health.engine,
            "ok": engine_health.ok,
            "detail": engine_health.detail,
        }
        if not engine_health.ok:
            problems.append(f"avatar: {engine_health.detail}")
    except Exception as exc:  # configuracao invalida nao derruba o endpoint
        engine_info = {"engine": settings.avatar_engine, "ok": False, "detail": str(exc)}
        problems.append(f"avatar: {exc}")

    # Banco ausente nao e' problema por si: o servico funciona so' com codigo
    # de acesso. Vira problema quando foi configurado e nao conectou.
    contas = {"configurado": banco.configurado, "ligado": banco.ligado}
    if banco.configurado and not banco.ligado:
        problems.append("banco de contas configurado mas sem conexao")

    return {
        "ok": not problems,
        "avatar": engine_info,
        "cerebro": {"n8n": bool(settings.n8n_webhook_url)},
        "contas": contas,
        "problemas": problems,
    }


#: Motores de avatar que o app pode pedir, e o worker que atende cada um.
#: Cada worker roda com o seu proprio AVATAR_ENGINE; o token server so' escolhe
#: para quem despachar. Pedir um motor que nao tem worker no ar deixaria o
#: usuario numa sala vazia, entao o desconhecido cai no padrao.
def _agente_do_motor(motor: str) -> str:
    motor = (motor or "").strip().lower()
    if motor == "bithuman" and settings.agent_name_bithuman:
        return settings.agent_name_bithuman
    # Modo so' de voz. Se o worker nao estiver configurado, cai no padrao com
    # video: a conversa acontece, mas no motor caro. Preferir isso a recusar
    # e' decisao consciente - quem abriu o site nao tem como saber que falta
    # um servico do nosso lado.
    if motor == "voz" and settings.agent_name_voz:
        return settings.agent_name_voz
    return settings.agent_name


def _so_digitos(valor: str) -> str:
    """Normaliza telefone para so' digitos.

    A pessoa digita de todo jeito: com parenteses, traco, espaco, +55. O n8n
    do cliente filtra o banco por igualdade exata, entao duas grafias do mesmo
    numero viram duas pessoas diferentes. Normalizar aqui, uma vez, evita isso.
    """
    return re.sub(r"\D", "", valor or "")[:20]


async def dispatch_agent(room: str, motor: str = "", dados: dict | None = None) -> None:
    """Pede ao LiveKit que coloque o agente da IARA nesta sala.

    O agente registra com `agent_name`, entao o LiveKit NAO o coloca sozinho
    em sala nenhuma - e' de proposito, para ele nao entrar em sala que nao e'
    dele. Quem decide e' este servico, no momento em que emite o token.

    `motor` permite ter dois workers no ar ao mesmo tempo, um por motor de
    avatar, e deixar o app escolher. Serve para comparar LiveAvatar e bitHuman
    lado a lado sem mexer na configuracao do servidor entre um teste e outro.

    Se falhar, a chamada e' recusada aqui mesmo. A alternativa seria devolver
    o token e o usuario cair numa sala vazia, olhando para o circulo girando
    sem entender por que ninguem aparece.
    """
    agente = _agente_do_motor(motor)
    lkapi = api.LiveKitAPI(
        url=settings.livekit_url.replace("ws://", "http://").replace("wss://", "https://"),
        api_key=settings.livekit_api_key,
        api_secret=settings.livekit_api_secret,
    )
    try:
        await lkapi.agent_dispatch.create_dispatch(
            api.CreateAgentDispatchRequest(
                room=room,
                agent_name=agente,
                # Unico caminho para o agente saber quem esta do outro lado:
                # ele nao fala com o app, so' recebe o job. O que vai aqui
                # chega em ctx.job.metadata.
                metadata=json.dumps(dados or {}, ensure_ascii=False),
            )
        )
        logger.info("agente %s despachado para %s motor=%s", agente, room, motor or "padrao")
    except Exception as exc:
        logger.exception("falha ao despachar o agente para %s", room)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="A IARA esta indisponivel no momento.",
        ) from exc
    finally:
        await lkapi.aclose()


@app.post(
    "/token",
    response_model=TokenResponse,
    dependencies=[Depends(require_shared_secret)],
)
async def create_token(
    req: TokenRequest, authorization: str = Header(default="")
) -> TokenResponse:
    settings.require("livekit_url", "livekit_api_key", "livekit_api_secret")

    # Com banco ligado, quem manda e' a conta: a sessao diz quem e' a pessoa e
    # de qual empresa ela e'. O codigo no corpo passa a ser ignorado, para que
    # ninguem contorne a conta mandando um codigo solto.
    #
    # Sem banco, o servico continua funcionando so' com o codigo de acesso.
    # Isso mantem instalacoes antigas de pe e permite desenvolver sem Postgres.
    usuario: Usuario | None = None
    codigo_do_pedido = req.access_code
    if banco.ligado:
        usuario = await _usuario_autenticado(authorization)
        codigo_do_pedido = usuario.codigo_acesso or ""

    room = f"session-{uuid.uuid4()}"
    # Com conta, a identidade na sala e' o id do usuario, nao um UUID de
    # aparelho: assim a sala fica rastreavel ate a pessoa nos logs.
    bruto = f"u{usuario.id}" if usuario else req.user_id
    identity = _SAFE_IDENTITY.sub("_", bruto)[:128] or "user"
    ttl_minutes = settings.token_ttl_minutes

    grants = api.VideoGrants(
        room_join=True,
        room=room,
        # O app fala e assiste. Nao publica video, nao administra a sala.
        can_publish=True,
        can_publish_data=True,
        can_subscribe=True,
        # Necessario para o app avisar o agente de que ja esta recebendo o
        # avatar (atributo app.avatar_ready). Sem isto o agente comeca a falar
        # antes de o app assinar as faixas e o comeco da frase se perde.
        can_update_own_metadata=True,
        room_admin=False,
        room_create=False,
    )

    # Reserva o pior caso de minutos ANTES de emitir qualquer coisa. Se o
    # codigo nao servir, nada e' despachado e nenhum minuto pago e' aberto.
    autorizacao = await _autorizar(codigo_do_pedido, room)

    token = (
        api.AccessToken(settings.livekit_api_key, settings.livekit_api_secret)
        .with_identity(identity)
        .with_name((usuario.nome if usuario else "") or req.display_name or identity)
        .with_ttl(timedelta(minutes=ttl_minutes))
        .with_grants(grants)
        .to_jwt()
    )

    # O agente entra antes de o app conectar. Assim o avatar ja esta na sala
    # quando o usuario chega, em vez de o usuario esperar olhando o circulo.
    try:
        await dispatch_agent(
            room,
            req.avatar_engine,
            {
                # O telefone pode vir do pedido (web) ou da conta (app).
                "telefone": _so_digitos(req.telefone),
                "nome": (usuario.nome if usuario else req.display_name) or "",
                "codigo_acesso": autorizacao.codigo,
                "empresa": autorizacao.empresa,
            },
        )
    except Exception:
        # Despacho falhou: devolve a reserva, senao o minuto fica preso num
        # codigo por causa de um erro que nao foi do usuario.
        await codigos.encerrar(room, 0)
        raise

    logger.info(
        "token emitido room=%s identity=%s ttl=%smin codigo=%s empresa=%r",
        room, identity, ttl_minutes, autorizacao.codigo, autorizacao.empresa,
    )

    return TokenResponse(
        livekit_url=settings.livekit_url,
        token=token,
        room=room,
        expires_in_s=ttl_minutes * 60,
    )


# ============================================================
# Entrada pela web: telefone, sem conta
# ============================================================
#
# Endpoint separado do /token de proposito, e a diferenca importa.
#
# O /token, com banco ligado, exige sessao de conta e ignora o codigo do
# corpo, para que ninguem contorne a conta mandando um codigo solto. Na web
# nao existe conta: o cliente pediu entrada so' por telefone, sem SMS. Se
# fosse um `if` dentro do /token, a porta sem conta ficaria aberta tambem
# para o app, e qualquer um com a chave do APK pularia o login.
#
# A chave deste endpoint e' posta pelo nginx, nunca pelo navegador: um SPA
# nao tem onde guardar segredo. Quem chega aqui, portanto, e' qualquer
# visitante do site. As trancas sao o codigo de acesso, que reserva minuto
# antes de abrir sessao, e o freio em limites.py.


class WebSessionRequest(BaseModel):
    # Sem min_length de proposito: a validacao de tamanho e' feita abaixo,
    # depois de normalizar. Pelo pydantic a recusa viria com a mensagem
    # generica dele, e quem errou o telefone merece ouvir que falta o DDD.
    telefone: str = Field(default="", max_length=32)
    nome: str = Field(default="", max_length=120)
    access_code: str = Field(default="", max_length=64)
    avatar_engine: str = Field(default="", max_length=20)


#: Minimo de digitos de um telefone brasileiro utilizavel: 10 com DDD e fixo
#: de 8 digitos. Abaixo disso nao da' para procurar ninguem no banco do
#: cliente, e abrir uma sessao paga para um numero que nunca vai casar e'
#: dinheiro jogado fora. Recusar aqui e' mais barato e mais claro.
_MIN_DIGITOS_TELEFONE = 10

#: Freio em memoria. Ver limites.py para o que ele cobre e o que nao cobre.
freio = FreioDeSessoes()


def _identidade_web(telefone: str) -> str:
    """Identidade da pessoa na sala, derivada do telefone.

    Hash, e nao o numero: a identidade aparece nos registros do LiveKit,
    que e' servico de terceiro, e telefone e' dado pessoal. O hash e'
    estavel, entao ainda da' para seguir a mesma pessoa entre sessoes
    quando preciso investigar algo.
    """
    digest = hashlib.sha256(telefone.encode("utf-8")).hexdigest()[:12]
    return f"web-{digest}"


@app.post(
    "/web/session",
    response_model=TokenResponse,
    dependencies=[Depends(require_shared_secret)],
)
async def web_session(
    req: WebSessionRequest,
    x_forwarded_for: str = Header(default=""),
) -> TokenResponse:
    settings.require("livekit_url", "livekit_api_key", "livekit_api_secret")

    telefone = _so_digitos(req.telefone)
    if len(telefone) < _MIN_DIGITOS_TELEFONE:
        raise HTTPException(
            # Literal: o nome da constante mudou entre versoes do starlette e
            # a antiga passou a avisar de depreciacao em todo pedido recusado.
            status_code=422,
            detail="Digite o telefone com DDD.",
        )

    # O primeiro da lista e' o cliente; o resto e' cadeia de proxy.
    ip = (x_forwarded_for.split(",")[0] or "").strip()[:45]

    try:
        freio.registrar(telefone, ip)
    except LimiteExcedido as exc:
        logger.warning("freio recusou telefone=...%s ip=%s", telefone[-4:], ip)
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=exc.mensagem,
            headers={"Retry-After": str(exc.espera_s)},
        ) from exc

    room = f"session-{uuid.uuid4()}"

    grants = api.VideoGrants(
        room_join=True,
        room=room,
        can_publish=True,
        can_publish_data=True,
        can_subscribe=True,
        # Mesmo motivo do app: sem isto o navegador nao consegue avisar que
        # ja' esta recebendo o avatar, e o comeco da saudacao se perde.
        can_update_own_metadata=True,
        room_admin=False,
        room_create=False,
    )

    # Reserva antes de emitir, igual ao /token: codigo que nao serve nao
    # chega a abrir sala nem a despachar agente.
    autorizacao = await _autorizar(req.access_code, room)

    identity = _identidade_web(telefone)
    ttl_minutes = settings.token_ttl_minutes

    token = (
        api.AccessToken(settings.livekit_api_key, settings.livekit_api_secret)
        .with_identity(identity)
        .with_name(req.nome or "Visitante")
        .with_ttl(timedelta(minutes=ttl_minutes))
        .with_grants(grants)
        .to_jwt()
    )

    try:
        await dispatch_agent(
            room,
            req.avatar_engine,
            {
                "telefone": telefone,
                "nome": req.nome,
                "codigo_acesso": autorizacao.codigo,
                "empresa": autorizacao.empresa,
            },
        )
    except Exception:
        await codigos.encerrar(room, 0)
        raise

    logger.info(
        "sessao web room=%s telefone=...%s codigo=%s empresa=%r",
        room, telefone[-4:], autorizacao.codigo, autorizacao.empresa,
    )

    return TokenResponse(
        livekit_url=settings.livekit_url,
        token=token,
        room=room,
        expires_in_s=ttl_minutes * 60,
    )


# ============================================================
# Fim de sessao: o agente avisa quanto tempo a conversa durou
# ============================================================


class FimDeSessao(BaseModel):
    room: str = Field(min_length=1, max_length=200)
    minutos: float = Field(ge=0, le=24 * 60)


@app.post("/session-ended", dependencies=[Depends(require_shared_secret)])
async def session_ended(req: FimDeSessao) -> dict:
    """Acerta a reserva de minutos com a duracao real.

    Chamado pelo agente no shutdown, em 127.0.0.1. Idempotente: a segunda
    chamada para a mesma sala nao cobra de novo.

    Se esta chamada nunca chegar, porque o agente morreu, a reserva do pior
    caso continua debitada. E' o lado certo para errar.
    """
    try:
        resultado = await codigos.encerrar(req.room, req.minutos)
    except (OSError, ValueError):
        logger.exception("falha ao acertar a sessao %s", req.room)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="indisponivel"
        ) from None
    return {"ok": True, "acerto": resultado}


# ============================================================
# Administracao dos codigos (apenas 127.0.0.1; use deploy/codes.py)
# ============================================================


class NovoCodigo(BaseModel):
    empresa: str = Field(min_length=1, max_length=200)
    codigo: str | None = Field(default=None, max_length=64)
    validade: str | None = Field(default=None, max_length=10)
    teto_minutos: int | None = Field(default=None, ge=1, le=1_000_000)


class AlteraCodigo(BaseModel):
    empresa: str | None = Field(default=None, max_length=200)
    ativo: bool | None = None
    validade: str | None = Field(default=None, max_length=10)
    teto_minutos: int | None = Field(default=None, ge=1, le=1_000_000)


@app.get("/admin/codes", dependencies=[Depends(require_admin_token)])
async def admin_listar() -> dict:
    return {"codigos": await codigos.listar()}


@app.post("/admin/codes", dependencies=[Depends(require_admin_token)])
async def admin_criar(req: NovoCodigo) -> dict:
    try:
        return await codigos.criar(
            req.empresa,
            codigo=req.codigo,
            validade=req.validade,
            teto_minutos=req.teto_minutos,
        )
    except CodigoInvalido as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=exc.motivo) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="validade deve ser AAAA-MM-DD",
        ) from exc


@app.patch("/admin/codes/{codigo}", dependencies=[Depends(require_admin_token)])
async def admin_alterar(codigo: str, req: AlteraCodigo) -> dict:
    try:
        return await codigos.alterar(codigo, **req.model_dump())
    except CodigoInvalido as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=exc.motivo) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="validade deve ser AAAA-MM-DD",
        ) from exc


@app.delete("/admin/codes/{codigo}", dependencies=[Depends(require_admin_token)])
async def admin_remover(codigo: str) -> dict:
    try:
        await codigos.remover(codigo)
    except CodigoInvalido as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=exc.motivo) from exc
    return {"ok": True}


# ============================================================
# Contas: cadastro e entrada
# ============================================================


class CadastroRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    senha: str = Field(min_length=1, max_length=200)
    nome: str = Field(default="", max_length=120)
    # Diz de qual empresa a pessoa e'. Exigido: sem isto qualquer um criaria
    # conta e voltariamos ao problema que o codigo de acesso veio resolver.
    access_code: str = Field(default="", max_length=64)


class EntrarRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    senha: str = Field(min_length=1, max_length=200)


class SessaoResponse(BaseModel):
    session_token: str
    email: str
    nome: str
    expires_at: str


def _exigir_banco() -> None:
    if not banco.ligado:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Cadastro indisponivel no momento.",
        )


async def _conferir_codigo_do_cadastro(codigo: str) -> str | None:
    """O codigo so' e' validado, nunca consumido: cadastrar nao gasta minuto."""
    if not settings.access_codes_required:
        return None
    try:
        return await codigos.validar(codigo)
    except CodigoInvalido as exc:
        raise _recusar_codigo(exc, origem="cadastro") from exc


@app.post("/auth/register", response_model=SessaoResponse, dependencies=[Depends(require_shared_secret)])
async def registrar(req: CadastroRequest) -> SessaoResponse:
    _exigir_banco()
    codigo = await _conferir_codigo_do_cadastro(req.access_code)
    try:
        await usuarios.cadastrar(
            email=req.email, senha=req.senha, nome=req.nome, codigo_acesso=codigo
        )
        # Entra direto apos cadastrar: pedir para digitar a senha de novo na
        # sequencia nao protege nada e so' irrita.
        sessao = await usuarios.entrar(email=req.email, senha=req.senha)
    except ErroDeCadastro as exc:
        raise HTTPException(status_code=exc.status, detail=exc.mensagem) from exc

    logger.info("cadastro concluido email=%s empresa=%s", sessao.usuario.email, codigo)
    return SessaoResponse(
        session_token=sessao.token,
        email=sessao.usuario.email,
        nome=sessao.usuario.nome,
        expires_at=sessao.expira_em.isoformat(timespec="seconds"),
    )


@app.post("/auth/login", response_model=SessaoResponse, dependencies=[Depends(require_shared_secret)])
async def entrar(req: EntrarRequest) -> SessaoResponse:
    _exigir_banco()
    try:
        sessao = await usuarios.entrar(email=req.email, senha=req.senha)
    except ErroDeCadastro as exc:
        raise HTTPException(status_code=exc.status, detail=exc.mensagem) from exc

    logger.info("entrada email=%s", sessao.usuario.email)
    return SessaoResponse(
        session_token=sessao.token,
        email=sessao.usuario.email,
        nome=sessao.usuario.nome,
        expires_at=sessao.expira_em.isoformat(timespec="seconds"),
    )


@app.post("/auth/logout", dependencies=[Depends(require_shared_secret)])
async def sair(authorization: str = Header(default="")) -> dict:
    if banco.ligado:
        await usuarios.sair(_token_do_header(authorization))
    return {"ok": True}
