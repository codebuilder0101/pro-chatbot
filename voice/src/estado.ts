/**
 * Estado da conversa.
 *
 * Sem `faixaAvatar`, e isso e' a diferenca de fundo entre este produto e o de
 * video. La' a chegada da faixa de video era o sinal de que a IARA entrou;
 * aqui nao existe faixa de video nenhuma, entao quem diz que ela chegou e' a
 * faixa de AUDIO dela. Ver `src/sala.ts`.
 *
 * Os rotulos que a pessoa le sao os mesmos do avatar de video de proposito:
 * quando o cliente relata "travou em Chamando a IARA", a frase tem de apontar
 * para o mesmo lugar nos dois produtos, senao cada relato vira uma
 * investigacao diferente.
 */

export type Fase =
  /** Pedindo telefone. */
  | 'entrada'
  /** Identificada, pronta para comecar. */
  | 'inicio'
  /** Pedindo token e abrindo a sala. */
  | 'conectando'
  /** Na sala, mas a IARA ainda nao publicou audio. */
  | 'esperandoIara'
  /** Audio dela chegando, conversa rolando. */
  | 'ativa'
  /** Perdemos a rede; tentando voltar. */
  | 'reconectando'
  /** Acabou. Ver `motivoFim`. */
  | 'encerrada'
  /** Falhou antes de comecar. Ver `erro`. */
  | 'falhou'

/**
 * O que a IARA esta fazendo agora.
 *
 * `falando` NAO vem do atributo `lk.agent.state`, e isso foi aprendido na
 * pratica no avatar de video: o agente marca "speaking" quando entrega o
 * audio, que ainda precisa trafegar. O rotulo acendia antes de o som sair.
 * Quem manda em `falando` e' a energia de audio que chegou de verdade.
 */
export type EstadoAgente = 'desconhecido' | 'iniciando' | 'ouvindo' | 'pensando' | 'falando'

export type MotivoFim = 'usuario' | 'servidor' | 'rede'

export interface Estado {
  fase: Fase
  agente: EstadoAgente
  micAtivo: boolean
  motivoFim: MotivoFim | null
  erro: string | null
  /** Aviso discreto que nao derruba a sessao, ex.: reconectando. */
  aviso: string | null
  segundos: number
  /**
   * O navegador bloqueou o audio por politica de autoplay.
   *
   * Aqui isto e' mais grave do que no avatar de video. La', com o som
   * travado, a pessoa pelo menos via a boca se mexendo e sabia que algo
   * acontecia. Aqui ela ve uma tela parada e silencio, e conclui que o
   * produto nao funciona.
   */
  audioBloqueado: boolean
  telefone: string
  nome: string
  codigo: string
  /** Ja pedimos o microfone e a pessoa negou. */
  micNegado: boolean
  /**
   * O servidor recusou o codigo da empresa.
   *
   * Nao e' so' um detalhe do erro: e' o que manda a tela de entrada mostrar
   * de novo o campo do codigo, que fica escondido quando a guia ja' tem um.
   * Sem isto, quem guardou um codigo errado nao tem onde corrigir. Ver
   * `esquecerCodigo` em `src/sessao.ts`.
   */
  codigoRecusado: boolean
  /** Verdadeiro enquanto um pedido ao servidor esta no ar. */
  carregando: boolean
}

export const ESTADO_INICIAL: Estado = {
  fase: 'entrada',
  agente: 'desconhecido',
  micAtivo: true,
  motivoFim: null,
  erro: null,
  aviso: null,
  segundos: 0,
  audioBloqueado: false,
  telefone: '',
  nome: '',
  codigo: '',
  micNegado: false,
  codigoRecusado: false,
  carregando: false,
}

export function estadoDoAgente(bruto: string | undefined): EstadoAgente {
  switch ((bruto ?? '').toLowerCase()) {
    case 'initializing':
      return 'iniciando'
    case 'listening':
      return 'ouvindo'
    case 'thinking':
      return 'pensando'
    case 'speaking':
      return 'falando'
    default:
      return 'desconhecido'
  }
}

/** Store minima: um objeto, um conjunto de ouvintes, nada de framework. */
export class Loja {
  private estado: Estado
  private ouvintes = new Set<(e: Estado) => void>()

  constructor(inicial: Estado = ESTADO_INICIAL) {
    this.estado = { ...inicial }
  }

  get atual(): Estado {
    return this.estado
  }

  altera(parte: Partial<Estado>): void {
    this.estado = { ...this.estado, ...parte }
    for (const ouvinte of this.ouvintes) ouvinte(this.estado)
  }

  escuta(ouvinte: (e: Estado) => void): () => void {
    this.ouvintes.add(ouvinte)
    ouvinte(this.estado)
    return () => this.ouvintes.delete(ouvinte)
  }
}
