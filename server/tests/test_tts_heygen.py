"""Testes do adaptador de voz da HeyGen. Rodam sem rede.

    python tests/test_tts_heygen.py

Cobrem a unica parte do adaptador que erra calada: a leitura do WAV.

Cada pedaco que a HeyGen manda no SSE e' um arquivo WAV inteiro, com
cabecalho proprio. Emendar os pedacos como vieram poe 44 bytes de cabecalho
no meio do audio a cada pedaco, e isso nao levanta erro nenhum: so' sai um
estalo no alto-falante. Um teste e' o unico jeito de isso nao voltar.
"""

from __future__ import annotations

import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from livekit.agents import APIConnectionError  # noqa: E402

from agent.tts_heygen import _pcm_de_wav  # noqa: E402


def _wav(
    pcm: bytes,
    *,
    taxa: int = 44100,
    canais: int = 1,
    bits: int = 16,
    extra: bytes = b"",
) -> bytes:
    """Monta um WAV. `extra` entra como bloco antes do `data`."""
    fmt = struct.pack("<HHIIHH", 1, canais, taxa, taxa * canais * bits // 8, canais * bits // 8, bits)
    corpo = b"WAVE" + b"fmt " + struct.pack("<I", len(fmt)) + fmt
    corpo += extra
    corpo += b"data" + struct.pack("<I", len(pcm)) + pcm
    return b"RIFF" + struct.pack("<I", len(corpo)) + corpo


def _bloco(nome: bytes, carga: bytes) -> bytes:
    """Um bloco RIFF qualquer, com o enchimento de alinhamento se precisar."""
    return nome + struct.pack("<I", len(carga)) + carga + (b"\x00" if len(carga) % 2 else b"")


def main() -> int:
    ok = 0
    fail = 0

    def confere(desc: str, obtido, esperado) -> None:
        nonlocal ok, fail
        if obtido == esperado:
            print(f"  ok      {desc}")
            ok += 1
        else:
            print(f"  FALHOU  {desc}: esperado {esperado!r}, veio {obtido!r}")
            fail += 1

    def recusa(desc: str, bruto: bytes) -> None:
        nonlocal ok, fail
        try:
            _pcm_de_wav(bruto)
        except APIConnectionError:
            print(f"  ok      recusa: {desc}")
            ok += 1
        except Exception as exc:  # noqa: BLE001
            print(f"  FALHOU  {desc}: erro errado {type(exc).__name__}: {exc}")
            fail += 1
        else:
            print(f"  FALHOU  {desc}: deveria ter recusado")
            fail += 1

    amostras = bytes(range(256)) * 4

    print("leitura do WAV")
    confere("tira o cabecalho de 44 bytes", _pcm_de_wav(_wav(amostras)), amostras)
    confere("audio vazio nao quebra", _pcm_de_wav(_wav(b"")), b"")

    # O motivo de o cabecalho ser percorrido e nao pulado: um bloco a mais
    # antes do `data` desloca tudo, e pular 44 bytes fixos devolveria ruido.
    com_list = _wav(amostras, extra=_bloco(b"LIST", b"INFOIART" + b"HeyGen\x00\x00"))
    confere("acha o `data` depois de um LIST", _pcm_de_wav(com_list), amostras)

    com_fact = _wav(amostras, extra=_bloco(b"fact", struct.pack("<I", len(amostras) // 2)))
    confere("acha o `data` depois de um fact", _pcm_de_wav(com_fact), amostras)

    # Bloco de tamanho impar leva um byte de enchimento que nao entra no
    # tamanho declarado. Quem nao somar esse byte le o proximo bloco torto.
    com_impar = _wav(amostras, extra=_bloco(b"LIST", b"abc"))
    confere("respeita o enchimento de bloco impar", _pcm_de_wav(com_impar), amostras)

    # O `data` pode declarar menos que o resto do arquivo.
    inteiro = _wav(amostras)
    confere("respeita o tamanho declarado", _pcm_de_wav(inteiro + b"lixo no fim"), amostras)

    print()
    print("recusas")
    recusa("nao e' RIFF", b"isto nao e um wav de jeito nenhum")
    recusa("RIFF sem WAVE", b"RIFF" + struct.pack("<I", 4) + b"AVI ")
    recusa("curto demais", b"RIF")
    recusa("sem bloco data", b"RIFF" + struct.pack("<I", 12) + b"WAVE" + _bloco(b"LIST", b"xy"))

    # Se a HeyGen mudar a taxa sem avisar, emendar num fluxo declarado como
    # 44,1 kHz nao da erro: so' deixa a voz dela grave e arrastada. Falhar
    # alto aqui e' o que impede isso de virar uma sessao inteira de caca.
    recusa("taxa diferente de 44100", _wav(amostras, taxa=48000))
    recusa("audio em estereo", _wav(amostras, canais=2))
    recusa("8 bits em vez de 16", _wav(amostras, bits=8))

    print(f"\n{ok} passaram, {fail} falharam")
    return 1 if fail else 0


if __name__ == "__main__":
    sys.exit(main())
