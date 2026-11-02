/**
 * Tela de fim e de falha, equivalente a `EndScreen.kt`.
 *
 * As frases sao as mesmas do app de proposito: quando o cliente relata o que
 * a pessoa viu, a frase tem de apontar para o mesmo lugar nos dois clientes.
 */

import type { Estado, MotivoFim } from '../estado'
import { h, texto, type Tela } from '../ui'

function fraseDoMotivo(motivo: MotivoFim | null): string {
  switch (motivo) {
    case 'rede':
      return 'Perdemos a conexao e nao consegui voltar.'
    case 'servidor':
      return 'A sessao chegou ao tempo maximo.'
    default:
      return 'Ate a proxima.'
  }
}

export function telaFim(aoRecomecar: () => void): Tela<Estado> {
  const titulo = h('h1', {}, 'Conversa encerrada')
  const detalhe = h('p', { class: 'dica' })
  const botao = h('button', { class: 'botao', type: 'button' }, 'Conversar de novo')
  botao.addEventListener('click', aoRecomecar)

  const el = h(
    'section',
    { class: 'tela' },
    h('div', { class: 'coluna' }, titulo, detalhe, botao),
  )

  return {
    el,
    atualizar(estado: Estado) {
      const falhou = Boolean(estado.erro)
      texto(titulo, falhou ? 'Nao consegui conectar' : 'Conversa encerrada')
      texto(detalhe, estado.erro ?? fraseDoMotivo(estado.motivoFim))
      texto(botao, falhou ? 'Tentar de novo' : 'Conversar de novo')
    },
  }
}
