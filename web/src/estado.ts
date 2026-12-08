/**
 * Estado da conversa, espelhando `CallState.kt` do app.
 *
 * Os nomes das fases sao os mesmos de proposito: quando o cliente relata
 * "travou em Chamando a IARA", a frase tem de apontar para o mesmo lugar nos
 * dois clientes, senao cada relato vira uma investigacao diferente.
 */

import type { RemoteVideoTrack } from 'livekit-client'

export type Fase =
  /** Pedindo telefone. Nao existe no app, que usa conta com email e senha. */
  | 'entrada'
  /** Identificada, pronta para comecar. */
  | 'inicio'
  /** Pedindo token e abrindo a sala. */
  | 'conectando'
  /** Na sala, mas o avatar ainda nao publicou video. */
  | 'esperandoAvatar'
  /** Video na tela, conversa rolando. */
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
 * pratica: o agente marca "speaking" quando entrega o audio ao motor de
 * avatar, que ainda precisa renderizar e transmitir. O rotulo acendia antes
 * de a boca se mexer. Quem manda em `falando` e a energia de audio que
 * chegou de verdade.
 */
export type EstadoAgente = 'desconhecido' | 'iniciando' | 'ouvindo' | 'pensando' | 'falando'

export type MotivoFim = 'usuario' | 'servidor' | 'rede'

export interface Estado {
  fase: Fase
  agente: EstadoAgente
  micAtivo: boolean
  faixaAvatar: RemoteVideoTrack | null
  motivoFim: MotivoFim | null
  erro: string | null
  /** Aviso discreto que nao derruba a sessao, ex.: reconectando. */
  aviso: string | null
  segundos: number
  /**
   * So existe na web: o navegador bloqueou o audio por politica de autoplay.
   * Sem tratar isso a IARA fala e ninguem ouve, sem erro nenhum na tela.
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
   * E o que manda a tela de entrada mostrar de novo o campo do codigo, que
   * fica escondido quando a guia ja tem um. Ver `esquecerCodigo` em
   * `src/sessao.ts`.
   */
  codigoRecusado: boolean
  /** Verdadeiro enquanto um pedido ao servidor esta no ar. */
  carregando: boolean
}

export const ESTADO_INICIAL: Estado = {
  fase: 'entrada',
  agente: 'desconhecido',
  micAtivo: true,
  faixaAvatar: null,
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
