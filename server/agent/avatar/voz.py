"""Modo so' de voz: a IARA sem rosto.

Isto nao e' um fornecedor de avatar, e' a ausencia de um. Existe como motor
pelo mesmo motivo dos outros dois: o resto do agente conversa com
`AvatarEngine` e nao precisa saber se ha imagem. Sem este arquivo, "desligar
o video" viraria um `if` espalhado pelo entrypoint, e a regra do pacote
morreria junto.

As duas diferencas que importam de verdade:

`publishes_room_audio` False. Nos outros motores e' o avatar quem leva a voz
para dentro da sala, junto com o video, e por isso a AgentSession fica
proibida de publicar o audio dela - senao a pessoa ouve tudo duas vezes,
fora de sincronia. Aqui nao existe quem leve, entao a sessao volta a publicar
a propria voz. Esta unica linha e' a diferenca entre a IARA falar e a IARA
ficar muda.

`publishes_video` False. A sonda que mede o primeiro quadro do avatar nao tem
o que medir, e o cliente passa a sinalizar prontidao quando recebe o audio em
vez da imagem.

Sobre custo, que e' o motivo de este modo existir: este motor nao gasta nada.
E' o unico com essa propriedade, e e' todo o ponto dele.
"""

from __future__ import annotations

import logging
from typing import Any

from .base import AvatarEngine, Health

logger = logging.getLogger("iara.avatar.voz")


class SemAvatar(AvatarEngine):
    """Motor nulo: nao entra na sala, nao publica nada, nao cobra nada."""

    name = "voz"

    @property
    def publishes_room_audio(self) -> bool:
        return False

    @property
    def publishes_video(self) -> bool:
        return False

    async def start(self, session: Any, room: Any) -> None:
        # Nada a iniciar. A linha de log fica de proposito: lendo o log de uma
        # sessao, a ausencia de qualquer linha de avatar e' ambigua - pode ser
        # modo de voz, pode ser motor que falhou calado.
        logger.info("modo so' de voz: nenhum avatar entra na sala")

    async def aclose(self) -> None:
        return None

    async def health(self, deep: bool = False) -> Health:
        # Sempre pronto, inclusive com deep=True: nao ha chave, id, plugin
        # nem arquivo de modelo para conferir.
        return Health(True, self.name, "sem avatar, so' voz")
