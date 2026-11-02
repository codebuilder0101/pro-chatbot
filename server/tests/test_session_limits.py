"""Testes do cronometro de silencio da sessao.

Existe por causa de um defeito real, relatado pelos usuarios em 15/10/2026:
"trava em dois ou tres minutos, nao desconecta mas nao responde".

A causa era este cronometro. Ele media "tempo sem o usuario falar", e quem
escutava em silencio uma resposta longa era punido por isso. Nos dados reais,
10% das respostas do n8n passavam de 800 caracteres e a maior tinha 2781,
cerca de 3 minutos de fala continua. Com SESSION_SILENCE_TIMEOUT_S=90, a
sessao morria no meio da frase da IARA.

Zerar o cronometro no evento de mudanca de estado NAO resolve: o evento
dispara na transicao, e um discurso longo fica minutos sem transicao nenhuma.
Por isso o teste abaixo cobre justamente o caso longo.

    python tests/test_session_limits.py
"""

from __future__ import annotations

import asyncio
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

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


class _CtxFalso:
    """Faz o papel do JobContext: so' precisa registrar o shutdown."""

    def __init__(self) -> None:
        self.encerrado_por: str | None = None

    def shutdown(self, reason: str = "") -> None:
        self.encerrado_por = reason


async def main() -> int:
    from agent.agent import SessionLimits

    print("=== silencio de verdade encerra a sessao ===")
    ctx = _CtxFalso()
    lim = SessionLimits(ctx, max_minutes=0, silence_timeout_s=2)
    lim.start()
    await asyncio.sleep(3.5)
    checa(lim.reason == "silencio", "2s de silencio real encerram")
    await lim.aclose()

    print("\n=== a IARA falando NAO conta como silencio ===")
    ctx = _CtxFalso()
    lim = SessionLimits(ctx, max_minutes=0, silence_timeout_s=2)
    lim.start()
    # Ela comeca a falar e passa muito tempo sem nenhuma outra transicao,
    # que e' exatamente o caso da resposta longa.
    lim.marcar_fala_do_agente(True)
    await asyncio.sleep(5)
    checa(lim.reason is None, "5s de fala continua nao encerram, com limite de 2s")
    checa(ctx.encerrado_por is None, "nao pediu shutdown durante a fala")

    # Ela cala. A partir dai o silencio volta a contar.
    lim.marcar_fala_do_agente(False)
    await asyncio.sleep(3.5)
    checa(lim.reason == "silencio", "depois que ela cala, o silencio volta a contar")
    await lim.aclose()

    print("\n=== fala do usuario zera o cronometro ===")
    ctx = _CtxFalso()
    lim = SessionLimits(ctx, max_minutes=0, silence_timeout_s=3)
    lim.start()
    for _ in range(4):
        await asyncio.sleep(1.2)
        lim.touch()
    checa(lim.reason is None, "toques periodicos seguram a sessao")
    await lim.aclose()

    print("\n=== tempo maximo encerra mesmo com conversa ativa ===")
    ctx = _CtxFalso()
    lim = SessionLimits(ctx, max_minutes=0, silence_timeout_s=0)
    lim._max_seconds = 2  # equivale a max_minutes pequeno demais para o construtor
    lim.start()
    lim.marcar_fala_do_agente(True)
    await asyncio.sleep(3.5)
    checa(lim.reason == "tempo_maximo", "o teto de tempo vence a fala em andamento")
    await lim.aclose()

    print("\n=== fala presa nao segura a sessao para sempre ===")
    # O defeito de 02/11/2026: o cliente fecha a aba, a conexao do avatar cai,
    # e o evento de "parou de falar" nunca chega. O estado ficava preso em
    # falando e a sessao so' morria no teto de 20 minutos, debitando 20 do
    # codigo da empresa por uma conversa de 2.
    ctx = _CtxFalso()
    lim = SessionLimits(ctx, max_minutes=0, silence_timeout_s=2, fala_maxima_s=3)
    lim.start()
    lim.marcar_fala_do_agente(True)
    await asyncio.sleep(2.5)
    checa(lim.reason is None, "dentro do teto de fala, a sessao continua")
    await asyncio.sleep(4.0)
    checa(lim.reason == "silencio", "passado o teto, o silencio volta a correr")
    await lim.aclose()

    print("\n=== um 'speaking' repetido nao empurra o teto ===")
    # Se cada evento reiniciasse a janela, bastaria o SDK repetir o estado para
    # o teto nunca vencer, e o defeito voltaria pela porta de tras.
    ctx = _CtxFalso()
    lim = SessionLimits(ctx, max_minutes=0, silence_timeout_s=2, fala_maxima_s=3)
    lim.start()
    for _ in range(5):
        lim.marcar_fala_do_agente(True)
        await asyncio.sleep(1.0)
    checa(lim.reason is None or lim.reason == "silencio", "nao travou")
    await asyncio.sleep(3.0)
    checa(lim.reason == "silencio", "o teto venceu mesmo com o evento repetido")
    await lim.aclose()

    print("\n=== uma fala nova depois de calar ganha janela nova ===")
    ctx = _CtxFalso()
    lim = SessionLimits(ctx, max_minutes=0, silence_timeout_s=2, fala_maxima_s=4)
    lim.start()
    lim.marcar_fala_do_agente(True)
    await asyncio.sleep(2.0)
    lim.marcar_fala_do_agente(False)
    lim.marcar_fala_do_agente(True)
    await asyncio.sleep(3.0)
    checa(lim.reason is None, "a segunda fala nao herda o tempo da primeira")
    await lim.aclose()

    print("\n=== sala vazia encerra a sessao ===")
    from agent.agent import VigiaDePresenca, humanos_na_sala

    class _P:
        def __init__(self, kind: int) -> None:
            self.kind = kind

    class _Sala:
        def __init__(self) -> None:
            self.remote_participants: dict[str, _P] = {}
            self._handlers: dict[str, list] = {}

        def on(self, evento: str, handler) -> None:
            self._handlers.setdefault(evento, []).append(handler)

        def disparar(self, evento: str) -> None:
            for h in self._handlers.get(evento, []):
                h(None)

    # O avatar entra na sala como participante, com kind AGENT. Contar ele
    # faria a sala nunca parecer vazia, que e' o jeito silencioso de este
    # vigia nao servir para nada.
    sala = _Sala()
    sala.remote_participants = {"avatar": _P(4), "web-abc": _P(0)}
    checa(humanos_na_sala(sala) == 1, "o avatar nao conta como humano")
    sala.remote_participants = {"avatar": _P(4)}
    checa(humanos_na_sala(sala) == 0, "so' o avatar = sala vazia")
    checa(humanos_na_sala(object()) == 1, "sala ilegivel conta como ocupada")

    ctx = _CtxFalso()
    lim = SessionLimits(ctx, max_minutes=0, silence_timeout_s=0)
    vigia = VigiaDePresenca(sala, lim, carencia_s=2)
    vigia.start()
    sala.disparar("participant_disconnected")
    await asyncio.sleep(0.5)
    checa(lim.reason is None, "nao encerra antes da carencia")
    await asyncio.sleep(2.2)
    checa(lim.reason == "usuario_saiu", "encerra depois da carencia")
    await vigia.aclose()

    print("\n=== quem reconecta dentro da carencia nao perde a conversa ===")
    # O cliente web reconecta criando uma Room nova, o que chega aqui como
    # participante novo. Encerrar nesse meio tempo seria derrubar a conversa
    # de quem so' trocou de rede.
    sala = _Sala()
    sala.remote_participants = {"avatar": _P(4)}
    ctx = _CtxFalso()
    lim = SessionLimits(ctx, max_minutes=0, silence_timeout_s=0)
    vigia = VigiaDePresenca(sala, lim, carencia_s=2)
    vigia.start()
    sala.disparar("participant_disconnected")
    await asyncio.sleep(0.5)
    sala.remote_participants["web-abc"] = _P(0)
    sala.disparar("participant_connected")
    await asyncio.sleep(2.5)
    checa(lim.reason is None, "a volta dentro da carencia cancela o encerramento")
    checa(ctx.encerrado_por is None, "e nao pediu shutdown")
    await vigia.aclose()

    print("\n=== duracao informada para o acerto de minutos ===")
    ctx = _CtxFalso()
    lim = SessionLimits(ctx, max_minutes=20, silence_timeout_s=90)
    inicio = time.monotonic()
    await asyncio.sleep(1.1)
    m = lim.minutos_decorridos()
    checa(0.015 < m < 0.05, f"minutos_decorridos coerente ({m:.4f})")

    print()
    total = _ok + len(_falhas)
    if _falhas:
        print(f"{_ok}/{total} passaram. FALHAS:")
        for f in _falhas:
            print("  -", f)
        return 1
    print(f"{_ok}/{total} passaram")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
