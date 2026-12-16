"""Voz da IARA pela HeyGen, como alternativa a' ElevenLabs.

Por que isto existe
-------------------
Em 14/12/2026 o cliente ouviu as duas vozes lado a lado e escolheu a da
HeyGen: "esta com certeza e' a melhor voz para Iara". Ele colocou credito na
carteira da conta dele e pediu para os testadores usarem essa voz. A escolha
de timbre e' dele, e este arquivo existe para cumpri-la.

**O custo, medido, porque ele nao e' obvio e nao deve se perder.** Nos mesmos
tres disparos contra o endpoint de streaming de cada fornecedor, a ElevenLabs
devolveu o primeiro audio em 230, 237 e 257 ms, e a HeyGen Turbo em 425, 455
e 530 ms. Ou seja, **a HeyGen custa cerca de 200 ms a mais por resposta**. Em
14/12 eu medi tambem que o n8n sozinho leva 2,8 s na mediana, entao esses
200 ms sao perto de 7% da espera total, e nao a parte que decide se a
conversa parece lenta. Mas sao reais, e se um dia a espera do n8n cair, esta
diferenca passa a pesar. Por isso o motor e' escolhido por variavel de
ambiente, `TTS_ENGINE`, e trocar de volta e' uma linha no `.env`.

O que a API devolve, que nao e' o que parece
--------------------------------------------
`POST /v3/models/audio/tts/stream` devolve `text/event-stream`, e nao audio
cru. Cada linha e' `data: {"type":"audio","part_index":N,"audio":"<base64>"}`
e o fim e' um literal `data: [DONE]`, que **nao e' JSON** - tentar decodificar
levanta excecao, e por isso ele e' testado antes.

**A armadilha que custaria audio sujo:** cada parte vem como um arquivo WAV
completo, com cabecalho RIFF proprio, e nao como continuacao da anterior.
Conferido nas quatro partes de uma frase de teste: todas comecam com `RIFF` e
todas tem 44 bytes de cabecalho antes do bloco `data`. Emendar as partes como
vieram injetaria 44 bytes de lixo entre cada pedaco, que no alto-falante sao
estalos. Por isso cada parte e' aberta e so' o PCM de dentro e' empurrado.

O cabecalho e' lido de verdade, percorrendo os blocos RIFF, em vez de assumir
44 bytes: o formato permite blocos extras como `LIST` ou `fact` antes do
`data`, e a HeyGen nao promete em lugar nenhum que nunca vai mandar um.

Formato, conferido e nao suposto: PCM assinado de 16 bits, 44100 Hz, mono.

Outros detalhes que ja' custaram tempo
--------------------------------------
- `language` aceita so' o codigo ISO base. `pt` funciona, `pt-BR` devolve 400.
  Por isso o valor e' cortado no hifen antes de sair daqui.
- `heygen-voice-1-turbo` so' aceita vozes clonadas por amostra curta. A voz da
  IARA e' uma dessas - provado porque ela sintetizou sob o modelo
  `heygen-voice-1-turbo-free`, que recusa clone profissional. Se um dia a voz
  for trocada por uma profissional, o turbo passa a recusar e o caminho e'
  voltar para `heygen-voice-1`.
"""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import struct
from dataclasses import dataclass

import aiohttp
from livekit.agents import (
    APIConnectionError,
    APIConnectOptions,
    APIStatusError,
    APITimeoutError,
    tts,
    utils,
)

logger = logging.getLogger("iara.tts.heygen")

URL_STREAM = "https://api.heygen.com/v3/models/audio/tts/stream"

#: A HeyGen devolve sempre neste formato. Nao e' configuravel no pedido, entao
#: esta' fixo aqui e conferido em tempo de execucao a cada parte.
TAXA = 44100
CANAIS = 1


@dataclass
class _Opcoes:
    api_key: str
    voice_id: str
    model: str
    language: str


def _pcm_de_wav(bruto: bytes) -> bytes:
    """Devolve so' as amostras de dentro de um WAV, sem o cabecalho.

    Percorre os blocos RIFF ate achar o `data`, em vez de pular 44 bytes fixos:
    um `LIST` ou um `fact` antes do audio deslocaria tudo, e o resultado seria
    ruido no lugar da voz dela.

    Confere tambem o formato. Se a HeyGen mudar a taxa ou o numero de canais
    sem avisar, o certo e' falhar alto aqui: emendar 48 kHz num fluxo
    declarado como 44,1 kHz nao da erro nenhum, so' deixa a voz dela grave e
    arrastada, e isso levaria muito tempo para alguem entender.
    """
    if len(bruto) < 12 or bruto[:4] != b"RIFF" or bruto[8:12] != b"WAVE":
        raise APIConnectionError("a HeyGen devolveu um pedaco que nao e' WAV")

    pos = 12
    while pos + 8 <= len(bruto):
        bloco = bruto[pos : pos + 4]
        tam = struct.unpack("<I", bruto[pos + 4 : pos + 8])[0]
        corpo = pos + 8

        if bloco == b"fmt " and tam >= 16:
            _codigo, canais, taxa, _bps, _align, bits = struct.unpack(
                "<HHIIHH", bruto[corpo : corpo + 16]
            )
            if taxa != TAXA or canais != CANAIS or bits != 16:
                raise APIConnectionError(
                    f"a HeyGen mudou o formato do audio: {taxa} Hz, {canais} canal(is), "
                    f"{bits} bits; esperado {TAXA} Hz, {CANAIS}, 16"
                )

        if bloco == b"data":
            return bruto[corpo : corpo + tam]

        # Blocos RIFF sao alinhados em 2 bytes: um bloco de tamanho impar leva
        # um byte de enchimento que nao entra no tamanho declarado.
        pos = corpo + tam + (tam % 2)

    raise APIConnectionError("WAV da HeyGen sem bloco `data`")


class HeyGenTTS(tts.TTS):
    """Sintese pela HeyGen, uma frase por chamada.

    `streaming=False` de proposito. Existe um websocket
    (`/v3/models/audio/tts/stream-input`), mas o pipeline ja' quebra a resposta
    do n8n em frases e pede uma de cada vez; o ganho do websocket viria de
    alimentar texto em pedacos menores que a frase, que nao e' o nosso caso.
    Menos superficie, menos reconexao, mesmo tempo ate o primeiro som.
    """

    def __init__(
        self,
        *,
        api_key: str,
        voice_id: str,
        model: str = "heygen-voice-1-turbo",
        language: str = "pt",
    ) -> None:
        if not api_key:
            raise ValueError("HeyGenTTS precisa de uma chave de API")
        if not voice_id:
            raise ValueError("HeyGenTTS precisa de um voice_id")

        super().__init__(
            capabilities=tts.TTSCapabilities(streaming=False),
            sample_rate=TAXA,
            num_channels=CANAIS,
        )
        self._opts = _Opcoes(
            api_key=api_key,
            voice_id=voice_id,
            model=model,
            # `pt-BR` devolve 400; a API quer o codigo base.
            language=(language or "pt").split("-")[0].lower(),
        )
        self._sessao: aiohttp.ClientSession | None = None

    def _http(self) -> aiohttp.ClientSession:
        if self._sessao is None:
            self._sessao = utils.http_context.http_session()
        return self._sessao

    def synthesize(
        self,
        text: str,
        *,
        conn_options: APIConnectOptions | None = None,
    ) -> _Fala:
        return _Fala(
            tts=self,
            input_text=text,
            conn_options=conn_options or APIConnectOptions(),
        )


class _Fala(tts.ChunkedStream):
    """Uma frase: manda o texto, recebe o SSE, empurra o PCM de dentro."""

    def __init__(self, *, tts: HeyGenTTS, input_text: str, conn_options: APIConnectOptions):
        super().__init__(tts=tts, input_text=input_text, conn_options=conn_options)
        self._heygen = tts

    async def _run(self, output_emitter: tts.AudioEmitter) -> None:
        opts = self._heygen._opts
        corpo = {
            "voice_id": opts.voice_id,
            "text": self._input_text,
            "model": opts.model,
            "language": opts.language,
        }

        try:
            async with self._heygen._http().post(
                URL_STREAM,
                headers={
                    "x-api-key": opts.api_key,
                    "Content-Type": "application/json",
                },
                # `json=` serializa em utf-8 e marca o charset. Montar o corpo
                # a mao em cp1252 foi o que fez a API recusar texto acentuado
                # com "error parsing the body" - e todo texto dela tem acento.
                json=corpo,
                timeout=aiohttp.ClientTimeout(
                    total=30, sock_connect=self._conn_options.timeout
                ),
            ) as resp:
                if resp.status != 200:
                    raise APIStatusError(
                        message=(await resp.text())[:400],
                        status_code=resp.status,
                        request_id=None,
                        body=None,
                    )

                output_emitter.initialize(
                    request_id=utils.shortuuid(),
                    sample_rate=TAXA,
                    num_channels=CANAIS,
                    mime_type="audio/pcm",
                )

                partes = 0
                async for linha_bruta in resp.content:
                    linha = linha_bruta.decode("utf-8", "replace").strip()
                    if not linha.startswith("data:"):
                        continue

                    carga = linha[5:].strip()
                    # O fim do fluxo e' um literal, nao JSON. Testar antes de
                    # decodificar evita uma excecao a cada frase sintetizada.
                    if not carga or carga == "[DONE]":
                        continue

                    try:
                        evento = json.loads(carga)
                    except ValueError:
                        logger.warning("linha do SSE da HeyGen ilegivel, ignorada")
                        continue

                    if evento.get("type") == "error":
                        raise APIConnectionError(
                            f"a HeyGen recusou a sintese: {json.dumps(evento)[:300]}"
                        )
                    if evento.get("type") != "audio" or not evento.get("audio"):
                        continue

                    output_emitter.push(_pcm_de_wav(base64.b64decode(evento["audio"])))
                    partes += 1

                if partes == 0:
                    raise APIConnectionError("a HeyGen nao devolveu audio nenhum")

                output_emitter.flush()

        except asyncio.TimeoutError as e:
            raise APITimeoutError() from e
        except (APIStatusError, APIConnectionError, APITimeoutError):
            raise
        except aiohttp.ClientResponseError as e:
            raise APIStatusError(
                message=e.message, status_code=e.status, request_id=None, body=None
            ) from e
        except Exception as e:
            raise APIConnectionError() from e
