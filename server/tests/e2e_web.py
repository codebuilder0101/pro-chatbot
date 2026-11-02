"""Teste ponta a ponta da versao web: um "navegador virtual" conversando.

Irmao do `e2e_phone.py`, que imita o aplicativo. A diferenca esta so' na
porta de entrada, e e' justamente ela que precisa de prova:

  o app       ->  /auth/login  ->  /token    (conta, chave dentro do APK)
  a web       ->                   /api/session no nginx, SEM chave nenhuma

O cliente web nao manda `x-api-key`: um site nao tem onde guardar segredo.
Quem poe o cabecalho e' o nginx, no caminho para o 127.0.0.1. Este teste
chama como o navegador chama, de mao vazia, e se a injecao do nginx nao
estiver de pe a resposta e' 401 na primeira linha.

Depois disso o roteiro e' o mesmo do app, porque daqui para frente tudo e'
igual: entra na sala, publica microfone, espera o video do avatar, avisa
`app.avatar_ready=1`, ouve a saudacao e faz uma pergunta de verdade.

    # no VPS, antes do DNS existir: fala com o nginx local pelo Host
    E2E_ACCESS_CODE=TESTE234 python tests/e2e_web.py

    # depois do DNS e do certificado
    E2E_WEB_BASE=https://app.iara.ia.br E2E_ACCESS_CODE=TESTE234 \
        python tests/e2e_web.py

Custa creditos de verdade (avatar por minuto, ElevenLabs por caractere).
Roda no VPS, onde o .env de producao esta.
"""

from __future__ import annotations

import asyncio
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import aiohttp  # noqa: E402
from livekit import rtc  # noqa: E402

# Reaproveita o monitor de video e audio, a sintese de fala e o publicador de
# microfone. Duplicar isso significaria duas versoes do mesmo medidor, e a
# chance de uma delas medir errado sem ninguem notar.
from e2e_phone import (  # noqa: E402
    SAMPLE_RATE,
    Monitor,
    _log,
    publicar_fala,
    sintetizar,
)

FRASE_PADRAO = "Oi! Me conta o que e a NR-1."


async def pedir_sessao_web(
    http: aiohttp.ClientSession, base: str, host: str, telefone: str, nome: str, codigo: str
) -> dict:
    """Pede a sessao exatamente como o navegador: sem chave, so' JSON.

    O `Host` existe para o caso de o DNS ainda nao apontar para o VPS: o
    nginx escolhe o vhost pelo cabecalho, entao da' para exercitar o site de
    verdade falando com 127.0.0.1. Com DNS e certificado no ar, nao e' usado.
    """
    cabecalhos = {"content-type": "application/json"}
    if host:
        cabecalhos["Host"] = host

    async with http.post(
        f"{base}/api/session",
        json={"telefone": telefone, "nome": nome, "access_code": codigo},
        headers=cabecalhos,
        timeout=aiohttp.ClientTimeout(total=30),
    ) as r:
        corpo = await r.text()
        if r.status == 401:
            raise RuntimeError(
                "401 em /api/session: o nginx nao esta injetando o x-api-key, "
                "ou a chave do snippet nao casa com o .env. "
                "Rode deploy/steps/09_web.sh de novo."
            )
        if r.status != 200:
            raise RuntimeError(f"/api/session devolveu {r.status}: {corpo[:300]}")
        return json.loads(corpo)


async def main() -> int:
    frases = sys.argv[1:] or [FRASE_PADRAO]

    base = (os.environ.get("E2E_WEB_BASE") or "http://127.0.0.1").rstrip("/")
    # Com base em 127.0.0.1 o Host tem de ir na mao; com o dominio de verdade,
    # nao.
    host_padrao = os.environ.get("WEB_DOMAIN", "app.iara.ia.br").strip()
    host = "" if "//" in base and host_padrao in base else host_padrao

    codigo = os.environ.get("E2E_ACCESS_CODE", "").strip()
    telefone = os.environ.get("E2E_TELEFONE", "11999990001").strip()
    nome = os.environ.get("E2E_NOME", "Teste Web").strip()

    if not codigo:
        print("defina E2E_ACCESS_CODE com um codigo de acesso valido")
        print('crie um com: python deploy/codes.py criar "Teste" --teto 60')
        return 1

    print(f"=== navegador virtual -> {base}/api/session (Host: {host or 'proprio'}) ===")
    print(f"=== telefone {telefone}, codigo {codigo} ===")

    http = aiohttp.ClientSession()
    room = rtc.Room()
    mon = Monitor()
    ok = True

    try:
        creds = await pedir_sessao_web(http, base, host, telefone, nome, codigo)
        _log(f"sessao ok sem chave no cliente: sala={creds['room']} ttl={creds['expires_in_s']}s")

        # A identidade tem de ser o hash, nunca o telefone: ela aparece nos
        # registros do LiveKit, que e' servico de terceiro.
        mon.anexar(room)
        await room.connect(creds["livekit_url"], creds["token"])
        eu = room.local_participant.identity
        _log(f"entrou na sala como {eu}")
        if not eu.startswith("web-"):
            _log(f"FALHOU: identidade deveria comecar com 'web-', veio {eu!r}")
            ok = False
        if telefone[-6:] in eu:
            _log("FALHOU: o telefone esta visivel na identidade da sala")
            ok = False

        source = rtc.AudioSource(SAMPLE_RATE, 1)
        faixa = rtc.LocalAudioTrack.create_audio_track("microfone", source)
        await room.local_participant.publish_track(
            faixa, rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE)
        )
        _log("microfone publicado")

        # O mesmo handshake do app e do cliente web: avisar SO' depois do
        # primeiro frame. Avisar ao entrar na sala faz o agente falar antes de
        # o motor de avatar estar pronto, e a saudacao se perde.
        if await mon.esperar_video(timeout=45):
            await room.local_participant.set_attributes({"app.avatar_ready": "1"})
            _log("avisou app.avatar_ready=1 (depois do primeiro frame)")
        else:
            _log("FALHOU: avatar nao publicou video em 45s")
            ok = False

        comeco = mon.agora()
        inicio = await mon.esperar_fala(comeco, timeout=30)
        if inicio is not None:
            _log(f"OK: saudacao audivel {inicio - comeco:.1f}s depois do ready")
        else:
            _log("FALHOU: nenhuma saudacao audivel em 30s")
            ok = False

        await mon.esperar_silencio(quieto_por=12.0, timeout=120)

        for n, frase in enumerate(frases, 1):
            _log(f'usuario diz: "{frase}"')
            pcm = await sintetizar(http, frase)
            await publicar_fala(source, pcm)
            fim_da_fala = mon.agora()

            # quieto_por maior que N8N_TIMEOUT_S de proposito: a pausa entre a
            # frase de espera e a resposta de verdade nao pode ser lida como
            # fim de resposta.
            comecou, terminou = await mon.esperar_resposta_completa(fim_da_fala + 0.5)
            if comecou is None:
                _log(f"FALHOU: sem resposta audivel para a frase {n}")
                ok = False
            else:
                _log(f"OK: respondeu {comecou - fim_da_fala:.1f}s depois da pergunta")
                if not terminou:
                    _log("AVISO: a resposta nao chegou ao silencio no tempo esperado")

        _log(f"frames de video: {mon.video_frames}, trechos com audio: {len(mon.audio_janelas)}")

    finally:
        await mon.aclose()
        await room.disconnect()
        await http.close()

    print()
    print("RESULTADO:", "passou" if ok else "FALHOU")
    print()
    print("Confira no log do agente que a identidade chegou ao n8n:")
    print(f"  journalctl -u iara-agent --since '-5 min' | grep 'sessao identificada'")
    print(f"  esperado: telefone=...{telefone[-4:]} nome='{nome}'")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
