/**
 * Tela de entrada.
 *
 * A pessoa se identifica pelo telefone, porque e' assim que a plataforma do
 * cliente reconhece quem e': o fluxo do n8n procura o numero na base, confere
 * se esta autorizado e decide plano pago ou gratuito. Nome e' opcional, so'
 * para a IARA chamar a pessoa pelo nome.
 *
 * O campo do codigo da empresa aparece somente quando ele nao veio no link.
 * Ver `src/sessao.ts`, inclusive para por que o codigo guardado no endereco
 * do avatar de video nao vale aqui.
 */

import type { Identidade } from '../sessao'
import { formatarTelefone, soDigitos, telefoneValido } from '../sessao'
import { reivindicarAbertura, retratoReveal } from '../retratoReveal'
import { h, mostrar, texto, type Tela } from '../ui'
import type { Estado } from '../estado'

export function telaEntrada(
  inicial: Identidade,
  aoEntrar: (identidade: Identidade) => void,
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

  // Quem chegou pelo link da empresa nao ve este campo: o codigo ja' veio.
  const campoCodigo = h(
    'label',
    { for: 'codigo' },
    'Codigo de acesso',
    codigo,
    h('span', { class: 'dica' }, 'Quem contratou a IARA passou este codigo para a sua equipe.'),
  )
  mostrar(campoCodigo, !inicial.codigo)

  const erro = h('p', { class: 'erro', role: 'alert' })
  mostrar(erro, false)

  const botao = h('button', { class: 'botao', type: 'submit' }, 'Continuar')

  // Formata enquanto digita. `setSelectionRange` no fim evita o cursor
  // pular para o comeco quando o navegador reescreve o valor do campo.
  telefone.addEventListener('input', () => {
    telefone.value = formatarTelefone(telefone.value)
    telefone.setSelectionRange(telefone.value.length, telefone.value.length)
    mostrar(erro, false)
  })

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

    if (!codigo.value.trim() && !inicial.codigo) {
      texto(erro, 'Digite o codigo da sua empresa.')
      mostrar(erro, true)
      codigo.focus()
      return
    }

    mostrar(erro, false)
    aoEntrar({
      telefone: soDigitos(telefone.value),
      nome: nome.value.trim(),
      codigo: (codigo.value || inicial.codigo).trim(),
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
      h('p', { class: 'dica' }, 'Me diga o seu telefone para eu saber com quem estou falando.'),
      formulario,
      h(
        'p',
        { class: 'rodape-nota' },
        'A conversa e so por voz e o seu microfone so liga quando voce comeca.',
      ),
    ),
  )

  // A abertura toca uma vez por carregamento da pagina, e esta tela e'
  // reconstruida a cada visita: quem clicou em "Trocar telefone" cai aqui de
  // novo, e repetir a animacao atrasaria quem so' quer corrigir o numero.
  let primeiraPintura = true

  return {
    el,
    atualizar(estado: Estado) {
      // So' depois de o elemento estar no documento: antes disso o navegador
      // nao toca video nenhum.
      if (primeiraPintura) {
        primeiraPintura = false
        if (reivindicarAbertura()) retrato.revelar()
      }

      botao.disabled = estado.carregando
    },
  }
}
