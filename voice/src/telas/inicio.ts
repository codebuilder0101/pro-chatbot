/**
 * Tela inicial.
 *
 * Um botao so'. Nao ha escolha de modo aqui, e nao deve haver: este produto
 * e' a conversa por voz, e oferecer video num endereco que nao serve video
 * seria mentira.
 *
 * Tambem e' onde aparece a recusa do microfone, porque e' dela que a pessoa
 * sai para resolver: o cadeado da barra de endereco fica logo acima.
 */

import type { Estado } from '../estado'
import { reivindicarAbertura, retratoReveal } from '../retratoReveal'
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
  // botao com a borda cinza que o navegador desenha por padrao.
  const trocar = h('button', { class: 'botao botao--texto', type: 'button' }, 'Trocar telefone')
  trocar.addEventListener('click', acoes.aoTrocarTelefone)

  const quemEstaFalando = h('p', { class: 'rodape-nota' })

  const retrato = retratoReveal({ classe: 'retrato', lado: 148 })

  const el = h(
    'section',
    { class: 'tela' },
    h(
      'div',
      { class: 'coluna' },
      retrato.el,
      h('div', { class: 'logo-cartao' }, h('img', { src: '/iara-logo.png', alt: 'IARA' })),
      h('p', { class: 'tagline' }, 'Sua assistente por voz'),
      botao,
      h(
        'p',
        { class: 'dica' },
        'Toque, fale normalmente e ela responde. Pode interromper a qualquer momento.',
      ),
      erro,
      quemEstaFalando,
      trocar,
    ),
  )

  let primeiraPintura = true

  return {
    el,
    atualizar(estado: Estado) {
      // Quem recarregou a pagina com o telefone ja' guardado cai direto aqui
      // sem passar pela tela de entrada, entao a abertura e' desta tela. Quem
      // veio da entrada ja' a viu la', e `reivindicarAbertura` devolve falso.
      if (primeiraPintura) {
        primeiraPintura = false
        if (reivindicarAbertura()) retrato.revelar()
      }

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
