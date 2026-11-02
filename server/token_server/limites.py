"""Freio de abuso para a entrada pela web.

Por que isto existe, e e' especifico da web.

No app, a chave do token server mora dentro do APK e quem abre conversa
tem conta com email e senha. Na web nao ha nenhum dos dois: o navegador
nao pode guardar segredo, entao a chave e' injetada pelo nginx, e a
pessoa se identifica so' pelo telefone, sem SMS, porque foi o que o
cliente pediu. O resultado e' que qualquer um com o endereco consegue
pedir uma sessao.

A tranca de custo de verdade continua sendo o codigo de acesso: ele tem
validade, teto de minutos e reserva do pior caso antes de qualquer
sessao abrir. O que falta, e e' o que este modulo faz, e' impedir que um
laco de requisicoes queime o teto de uma empresa em segundos.

Limites deste freio, declarados de proposito:
  - vive na memoria do processo. Reinicio zera, e com mais de um worker
    cada um conta o seu. Serve contra clique duplo e contra laco bobo,
    nao contra ataque distribuido.
  - o IP vem do X-Forwarded-For posto pelo nginx. Da' para forjar se
    alguem falar direto com a porta 8080, que nao e' publicada.

Para passar disto, o caminho e' Redis ou o SMS que ficou de fora agora.
"""

from __future__ import annotations

import time
from collections import deque


class LimiteExcedido(Exception):
    """Pedido recusado pelo freio. `espera_s` diz quanto falta."""

    def __init__(self, mensagem: str, espera_s: int) -> None:
        super().__init__(mensagem)
        self.mensagem = mensagem
        self.espera_s = max(1, int(espera_s))


class FreioDeSessoes:
    """Conta inicios de sessao por chave, numa janela deslizante.

    Duas regras por telefone, porque elas pegam coisas diferentes:

    `intervalo_s` pega o clique duplo e o reload ansioso. Sem ele, dois
    pedidos em sequencia reservam minutos duas vezes e a segunda sala
    fica orfa, com a reserva presa ate o acerto.

    `por_hora` pega o laco. Com teto de 20 minutos por sessao, 12
    inicios na hora ja' e' mais do que qualquer pessoa de verdade faz.
    """

    def __init__(
        self,
        *,
        intervalo_s: float = 20.0,
        por_hora: int = 12,
        por_hora_ip: int = 40,
    ) -> None:
        self._intervalo_s = intervalo_s
        self._por_hora = por_hora
        self._por_hora_ip = por_hora_ip
        self._historico: dict[str, deque[float]] = {}

    # -- uso ------------------------------------------------------------

    def registrar(self, telefone: str, ip: str = "") -> None:
        """Permite ou recusa um inicio de sessao.

        Lanca LimiteExcedido. So' registra quando passa: um pedido
        recusado nao conta contra a pessoa, senao uma recusa empurraria a
        proxima tentativa para mais longe ainda.
        """
        agora = time.monotonic()

        if telefone:
            chave = f"tel:{telefone}"
            recentes = self._janela(chave, agora)

            if recentes and agora - recentes[-1] < self._intervalo_s:
                falta = self._intervalo_s - (agora - recentes[-1])
                raise LimiteExcedido(
                    "Aguarde alguns segundos antes de comecar outra conversa.",
                    falta,
                )

            if len(recentes) >= self._por_hora:
                raise LimiteExcedido(
                    "Voce abriu muitas conversas nesta hora. Tente mais tarde.",
                    3600 - (agora - recentes[0]),
                )

        if ip:
            recentes_ip = self._janela(f"ip:{ip}", agora)
            if len(recentes_ip) >= self._por_hora_ip:
                raise LimiteExcedido(
                    "Muitas conversas abertas desta rede. Tente mais tarde.",
                    3600 - (agora - recentes_ip[0]),
                )

        # Passou nas duas: agora sim conta.
        if telefone:
            self._historico.setdefault(f"tel:{telefone}", deque()).append(agora)
        if ip:
            self._historico.setdefault(f"ip:{ip}", deque()).append(agora)

    # -- interno --------------------------------------------------------

    def _janela(self, chave: str, agora: float) -> deque[float]:
        """Devolve os inicios da ultima hora, descartando o resto.

        A limpeza acontece na leitura. Sem ela o dicionario cresceria
        para sempre num servico que nao reinicia.
        """
        fila = self._historico.get(chave)
        if fila is None:
            return deque()
        limite = agora - 3600
        while fila and fila[0] < limite:
            fila.popleft()
        if not fila:
            # Nao deixa chave morta ocupando memoria.
            self._historico.pop(chave, None)
        return fila
