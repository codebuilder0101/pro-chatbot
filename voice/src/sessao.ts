/**
 * Quem esta do outro lado, do ponto de vista do navegador.
 *
 * Duas coisas acontecem aqui, e as duas tem motivo.
 *
 * **Telefone no sessionStorage, nao no localStorage.** O cliente pediu
 * assim, e a escolha e' boa: muita gente vai abrir a IARA num computador
 * compartilhado da empresa. Com sessionStorage, fechar a aba apaga; com
 * localStorage, o telefone da pessoa anterior ficaria la' esperando a
 * proxima. A guia aberta continua lembrando, entao recarregar a pagina no
 * meio de uma conversa nao faz ninguem digitar de novo.
 *
 * **Codigo da empresa pela URL.** O cliente quer que a pessoa digite apenas
 * o telefone. Mas telefone sozinho nao protege custo: cada minuto de
 * conversa e' pago, e o fluxo do n8n so' descobre que o visitante nao e'
 * cliente depois de a conversa abrir. Entao o codigo vem no link que a
 * empresa distribui, `?codigo=XXXX`, e fica guardado na guia.
 *
 * **Armadilha que ja' nos custou uma noite do cliente:** este armazenamento
 * e' por ORIGEM. O codigo guardado no endereco do avatar de video nao
 * atravessa para o endereco de voz, e vice-versa. Sao dois produtos em dois
 * enderecos, entao cada um precisa do seu proprio link com `?codigo=`.
 */

import { CHAVE_CODIGO, CHAVE_NOME, CHAVE_TELEFONE } from './config'

/** sessionStorage pode lancar: aba privada, cookies de terceiros bloqueados, politica de TI. */
function ler(chave: string): string {
  try {
    return sessionStorage.getItem(chave) ?? ''
  } catch {
    return ''
  }
}

function gravar(chave: string, valor: string): void {
  try {
    if (valor) sessionStorage.setItem(chave, valor)
    else sessionStorage.removeItem(chave)
  } catch {
    // Sem armazenamento a pagina continua funcionando; a pessoa so' digita
    // de novo se recarregar. Nao vale derrubar a conversa por isso.
  }
}

export interface Identidade {
  telefone: string
  nome: string
  codigo: string
}

/**
 * Monta a identidade a partir da URL e do que a guia ja' sabe.
 *
 * A URL vence o armazenamento: se a empresa manda um link novo com outro
 * codigo, e' esse que vale, senao a pessoa ficaria presa ao codigo antigo da
 * guia sem entender por que.
 */
export function identidadeInicial(): Identidade {
  const url = new URLSearchParams(location.search)
  const codigoDaUrl = (url.get('codigo') ?? url.get('code') ?? '').trim()
  const telefoneDaUrl = (url.get('telefone') ?? url.get('tel') ?? '').trim()

  const identidade: Identidade = {
    telefone: telefoneDaUrl || ler(CHAVE_TELEFONE),
    nome: ler(CHAVE_NOME),
    codigo: codigoDaUrl || ler(CHAVE_CODIGO),
  }

  if (codigoDaUrl) gravar(CHAVE_CODIGO, codigoDaUrl)

  // Tira os parametros da barra de endereco depois de guardar. Sao dados
  // pessoais e de acesso: no historico do navegador, num print de tela ou
  // num link reencaminhado, eles viajam junto.
  if (codigoDaUrl || telefoneDaUrl) {
    history.replaceState(null, '', location.pathname)
  }

  return identidade
}

export function guardarIdentidade(identidade: Identidade): void {
  gravar(CHAVE_TELEFONE, identidade.telefone)
  gravar(CHAVE_NOME, identidade.nome)
  gravar(CHAVE_CODIGO, identidade.codigo)
}

export function esquecerIdentidade(): void {
  gravar(CHAVE_TELEFONE, '')
  gravar(CHAVE_NOME, '')
  // O codigo da empresa fica: ele nao e' da pessoa, e sem ele o proximo
  // visitante do mesmo computador nao conseguiria entrar. Quando o codigo
  // guardado e' que esta' errado, quem apaga e' `esquecerCodigo`.
}

/**
 * Apaga so' o codigo da empresa, e mantem telefone e nome.
 *
 * **Existe por causa de uma armadilha que prendeu o cliente por cinco dias.**
 * O codigo digitado a mao era guardado na guia antes de o servidor dizer se
 * ele presta. Dai em diante a tela de entrada escondia o campo, porque codigo
 * guardado significa "veio no link da empresa, nao precisa digitar", e
 * "Trocar telefone" preserva o codigo de proposito. Resultado: quem errou uma
 * letra nao tinha mais onde corrigir. A tela de falha so' oferece "Tentar de
 * novo", que reenviava o mesmo codigo recusado, para sempre.
 *
 * Entao a regra e': codigo que o servidor recusou sai da guia na hora. O
 * codigo continua sendo guardado antes da resposta, porque e' isso que deixa
 * recarregar a pagina no meio do uso sem digitar tudo de novo; o que mudou e'
 * que agora ele nao sobrevive a uma recusa.
 */
export function esquecerCodigo(): void {
  gravar(CHAVE_CODIGO, '')
}

// ============================================================
// Telefone
// ============================================================

/** Minimo de digitos de um telefone brasileiro: DDD mais fixo de oito. */
const MIN_DIGITOS = 10

export function soDigitos(valor: string): string {
  return valor.replace(/\D/g, '')
}

/**
 * Formata enquanto a pessoa digita: (11) 98765-4321.
 *
 * Vale a pena porque o campo e' a primeira coisa que ela ve, e um numero
 * formatado deixa claro que o site entendeu o que foi digitado. O servidor
 * normaliza de novo de qualquer jeito; isto e' so' para os olhos.
 */
export function formatarTelefone(valor: string): string {
  const d = soDigitos(valor).slice(0, 11)
  if (d.length <= 2) return d
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
}

export function telefoneValido(valor: string): boolean {
  return soDigitos(valor).length >= MIN_DIGITOS
}
