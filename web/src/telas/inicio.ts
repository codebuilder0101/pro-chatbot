/**
 * Tela inicial, equivalente a `HomeScreen.kt`.
 *
 * Tambem e onde aparece a recusa do microfone, porque e dela que a pessoa
 * sai para resolver: o cadeado da barra de endereco fica logo acima.
 */

import { MOTOR_AVATAR } from '../config'
import type { Estado } from '../estado'
import { h, mostrar, texto, type Tela } from '../ui'

export function telaInicio(acoes: {
  aoComecar: () => void
  aoTrocarTelefone: () => void
}): Tela<Estado> {
  const erro = h('p', { class: 'erro', role: 'alert' })
  mostrar(erro, false)

  const botao = h('button', { class: 'botao', type: 'button' }, 'Conversar com a IARA')
  botao.addEventListener('click', acoes.aoComecar)

  // As duas classes, e nao so' a modificadora: `.botao--texto` muda fundo,
  // largura e cor, mas quem zera a borda e' `.botao`. Sozinha, ela deixava o
  // botao com a borda cinza que o navegador desenha por padrao, e o unico
  // botao da web saia com cara de formulario antigo.
  const trocar = h('button', { class: 'botao botao--texto', type: 'button' }, 'Trocar telefone')
  trocar.addEventListener('click', acoes.aoTrocarTelefone)

  const quemEstaFalando = h('p', { class: 'rodape-nota' })

  // Diz qual motor esta em uso, igual ao app. Sem isto, comparando os dois,
  // nao da para saber qual versao esta aberta.
  const motor = h(
    'p',
    { class: 'rodape-nota' },
    MOTOR_AVATAR === 'bithuman'
      ? 'Versao de teste: avatar bitHuman'
      : MOTOR_AVATAR === 'heygen'
        ? 'Versao de teste: avatar LiveAvatar'
        : '',
  )
  mostrar(motor, MOTOR_AVATAR === 'bithuman' || MOTOR_AVATAR === 'heygen')

  const el = h(
    'section',
    { class: 'tela' },
    h(
      'div',
      { class: 'coluna' },
      h('img', { class: 'retrato', src: '/iara-avatar.webp', alt: '', width: '148', height: '148' }),
      h(
        'div',
        { class: 'logo-cartao' },
        h('img', { src: '/iara-logo.png', alt: 'IARA' }),
      ),
      h('p', { class: 'tagline' }, 'Sua assistente por voz'),
      botao,
      h(
        'p',
        { class: 'dica' },
        'Toque, fale normalmente e ela responde. Pode interromper a qualquer momento.',
      ),
      erro,
      motor,
      quemEstaFalando,
      trocar,
    ),
  )

  return {
    el,
    atualizar(estado: Estado) {
      botao.disabled = estado.carregando
      if (estado.erro) {
        texto(erro, estado.erro)
        mostrar(erro, true)
      } else {
        mostrar(erro, false)
      }

      const rotulo = estado.nome
        ? `Conectada como ${estado.nome}`
        : estado.telefone
          ? `Telefone terminando em ${estado.telefone.slice(-4)}`
          : ''
      texto(quemEstaFalando, rotulo)
      mostrar(quemEstaFalando, Boolean(rotulo))
    },
  }
}
