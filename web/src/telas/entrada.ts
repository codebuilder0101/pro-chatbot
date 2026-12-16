/**
 * Tela de entrada. Nao existe no app, que usa conta com email e senha.
 *
 * Aqui a pessoa se identifica pelo telefone, porque e assim que a plataforma
 * do cliente reconhece quem e: o fluxo do n8n procura o numero na base,
 * confere se esta autorizado e decide plano pago ou gratuito. Nome e
 * opcional, so' para a IARA chamar a pessoa pelo nome.
 *
 * O campo do codigo da empresa aparece somente quando ele nao veio no link.
 * Ver `src/sessao.ts` para o porque.
 */

import type { Identidade } from '../sessao'
import { reivindicarAbertura, retratoReveal } from '../retratoReveal'
import { formatarTelefone, soDigitos, telefoneValido } from '../sessao'
import { h, mostrar, texto, type Tela } from '../ui'
import type { Estado } from '../estado'

export interface OpcoesEntrada {
  /** O servidor recusou este codigo: abrir o campo para a pessoa corrigir. */
  codigoRecusado?: boolean
  /** Mensagem que ja chega com a tela, ex.: a recusa do servidor. */
  erro?: string | null
}

export function telaEntrada(
  inicial: Identidade,
  aoEntrar: (identidade: Identidade) => void,
  opcoes: OpcoesEntrada = {},
): Tela<Estado> {
  const telefone = h('input', {
    id: 'telefone',
    type: 'tel',
    inputmode: 'tel',
    autocomplete: 'tel',
    placeholder: '(11) 98765-4321',
    required: 'required',
  })
  telefone.value = formatarTelefone(inicial.telefone)

  const nome = h('input', {
    id: 'nome',
    type: 'text',
    autocomplete: 'given-name',
    placeholder: 'Como prefere ser chamada',
    maxlength: '60',
  })
  nome.value = inicial.nome

  const codigo = h('input', {
    id: 'codigo',
    type: 'text',
    autocapitalize: 'characters',
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: 'Codigo da sua empresa',
    maxlength: '32',
  })
  codigo.value = inicial.codigo

  // Quem chegou pelo link da empresa nao ve este campo: o codigo ja veio.
  // Mas se o servidor recusou esse codigo, o campo tem de voltar, com o valor
  // recusado dentro: e olhando para ele que a pessoa acha a letra errada.
  const campoCodigo = h(
    'label',
    { for: 'codigo' },
    'Codigo de acesso',
    codigo,
    h('span', { class: 'dica' }, 'Quem contratou a IARA passou este codigo para a sua equipe.'),
  )
  const pedirCodigo = !inicial.codigo || Boolean(opcoes.codigoRecusado)
  mostrar(campoCodigo, pedirCodigo)

  const erro = h('p', { class: 'erro', role: 'alert' })
  if (opcoes.erro) texto(erro, opcoes.erro)
  mostrar(erro, Boolean(opcoes.erro))

  const botao = h('button', { class: 'botao', type: 'submit' }, 'Continuar')

  // Formata enquanto digita. `setSelectionRange` no fim evita o cursor
  // pular para o comeco quando o navegador reescreve o valor do campo.
  telefone.addEventListener('input', () => {
    telefone.value = formatarTelefone(telefone.value)
    telefone.setSelectionRange(telefone.value.length, telefone.value.length)
    mostrar(erro, false)
  })

  // Some com a recusa assim que a pessoa mexe no codigo: deixar a mensagem
  // antiga na tela enquanto ela digita a correcao parece que o novo valor ja
  // foi recusado tambem.
  codigo.addEventListener('input', () => mostrar(erro, false))

  const formulario = h(
    'form',
    { novalidate: 'novalidate' },
    h('label', { for: 'telefone' }, 'Seu telefone com DDD', telefone),
    h('label', { for: 'nome' }, 'Seu nome (opcional)', nome),
    campoCodigo,
    erro,
    botao,
  )

  formulario.addEventListener('submit', (evento) => {
    evento.preventDefault()

    if (!telefoneValido(telefone.value)) {
      texto(erro, 'Digite o telefone com DDD, como (11) 98765-4321.')
      mostrar(erro, true)
      telefone.focus()
      return
    }

    // Quando o campo esta escondido e porque o codigo veio do link, e o
    // campo ja nasceu com ele dentro. Entao este unico teste cobre os dois
    // casos sem precisar saber qual deles e.
    if (!codigo.value.trim()) {
      texto(erro, 'Digite o codigo da sua empresa.')
      mostrar(erro, true)
      mostrar(campoCodigo, true)
      codigo.focus()
      return
    }

    mostrar(erro, false)
    aoEntrar({
      telefone: soDigitos(telefone.value),
      nome: nome.value.trim(),
      codigo: codigo.value.trim(),
    })
  })

  const retrato = retratoReveal({ classe: 'retrato', lado: 148 })

  const el = h(
    'section',
    { class: 'tela' },
    h(
      'div',
      { class: 'coluna' },
      retrato.el,
      h('h1', {}, 'Oi, eu sou a IARA'),
      h(
        'p',
        { class: 'dica' },
        'Me diga o seu telefone para eu saber com quem estou falando.',
      ),
      formulario,
      h(
        'p',
        { class: 'rodape-nota' },
        'A conversa e por voz e o seu microfone so liga quando voce comeca.',
      ),
    ),
  )

  // Quem voltou por recusa de codigo veio para corrigir uma coisa so. Deixar
  // o cursor nela, ja selecionada, poupa a pessoa de cacar o campo e de
  // apagar caractere por caractere num teclado de celular. So depois de o
  // elemento estar no documento, senao o foco nao pega.
  let primeiraPintura = true

  return {
    el,
    atualizar(estado: Estado) {
      if (primeiraPintura) {
        primeiraPintura = false
        // Quem chega sem telefone guardado ve a abertura aqui; quem recarregou
        // ja' a viu na tela inicial. Uma so' por carregamento: repeti-la a cada
        // troca de tela cansa e atrapalha quem so' veio corrigir o numero.
        if (reivindicarAbertura()) retrato.revelar()
        if (opcoes.codigoRecusado) {
          codigo.focus()
          codigo.select()
        }
      }

      botao.disabled = estado.carregando
    },
  }
}
