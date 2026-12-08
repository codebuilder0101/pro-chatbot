/**
 * Testes da identidade no navegador.
 *
 * O telefone e o unico jeito de a plataforma do cliente saber quem esta
 * falando: o fluxo do n8n procura o numero na base e decide plano pago ou
 * gratuito. Se ele chegar com grafia diferente a cada vez, cada conversa
 * vira uma pessoa nova. Por isso a normalizacao tem teste.
 */

import { beforeEach, describe, expect, it } from 'vitest'

import {
  esquecerCodigo,
  esquecerIdentidade,
  formatarTelefone,
  guardarIdentidade,
  identidadeInicial,
  soDigitos,
  telefoneValido,
} from './sessao'

function irPara(busca: string): void {
  history.replaceState(null, '', `/${busca}`)
}

beforeEach(() => {
  sessionStorage.clear()
  irPara('')
})

describe('formatarTelefone', () => {
  it('monta a mascara brasileira conforme a pessoa digita', () => {
    expect(formatarTelefone('1')).toBe('1')
    expect(formatarTelefone('11')).toBe('11')
    expect(formatarTelefone('119')).toBe('(11) 9')
    expect(formatarTelefone('1198765')).toBe('(11) 9876-5')
    expect(formatarTelefone('1187654321')).toBe('(11) 8765-4321')
    expect(formatarTelefone('11987654321')).toBe('(11) 98765-4321')
  })

  it('ignora o que nao e digito e nao passa de onze', () => {
    expect(formatarTelefone('(11) 98765-4321')).toBe('(11) 98765-4321')
    expect(formatarTelefone('+55 11 98765 4321 999')).toBe('(55) 11987-6543')
  })
})

describe('soDigitos e telefoneValido', () => {
  it('reduz qualquer grafia aos digitos', () => {
    expect(soDigitos('+55 (11) 98765-4321')).toBe('5511987654321')
    expect(soDigitos('nada')).toBe('')
  })

  it('exige DDD mais numero', () => {
    expect(telefoneValido('(11) 98765-4321')).toBe(true)
    expect(telefoneValido('11 8765-4321')).toBe(true)
    expect(telefoneValido('98765-4321')).toBe(false)
    expect(telefoneValido('')).toBe(false)
  })
})

describe('identidadeInicial', () => {
  it('le o codigo do link e o guarda na guia', () => {
    irPara('?codigo=IARADEMO')
    const identidade = identidadeInicial()
    expect(identidade.codigo).toBe('IARADEMO')
    expect(sessionStorage.getItem('iara.codigo')).toBe('IARADEMO')
  })

  it('apaga os parametros da barra de endereco depois de guardar', () => {
    // Codigo de acesso e telefone no historico do navegador viajam em print
    // de tela e em link reencaminhado. Depois de lidos, saem da URL.
    irPara('?codigo=IARADEMO&telefone=11987654321')
    identidadeInicial()
    expect(location.search).toBe('')
  })

  it('o link vence o que a guia lembrava', () => {
    sessionStorage.setItem('iara.codigo', 'ANTIGO')
    irPara('?codigo=NOVO')
    expect(identidadeInicial().codigo).toBe('NOVO')
  })

  it('sem link, usa o que a guia lembra', () => {
    sessionStorage.setItem('iara.telefone', '5511987654321')
    sessionStorage.setItem('iara.codigo', 'IARADEMO')
    const identidade = identidadeInicial()
    expect(identidade.telefone).toBe('5511987654321')
    expect(identidade.codigo).toBe('IARADEMO')
  })

  it('aceita code e tel como apelidos', () => {
    irPara('?code=ABC12345&tel=11987654321')
    const identidade = identidadeInicial()
    expect(identidade.codigo).toBe('ABC12345')
    expect(identidade.telefone).toBe('11987654321')
  })
})

describe('esquecerIdentidade', () => {
  it('apaga a pessoa mas mantem o codigo da empresa', () => {
    // O computador pode ser compartilhado: o telefone e' da pessoa e tem de
    // sair, mas sem o codigo o proximo visitante nao conseguiria entrar.
    guardarIdentidade({ telefone: '5511987654321', nome: 'Ana', codigo: 'IARADEMO' })
    esquecerIdentidade()
    expect(sessionStorage.getItem('iara.telefone')).toBeNull()
    expect(sessionStorage.getItem('iara.nome')).toBeNull()
    expect(sessionStorage.getItem('iara.codigo')).toBe('IARADEMO')
  })
})

/**
 * O conserto do laco que prendeu o cliente no aplicativo de voz.
 *
 * `esquecerIdentidade` preserva o codigo de proposito, para o proximo
 * visitante do mesmo computador da empresa. Mas quando e o CODIGO que esta
 * errado, essa mesma gentileza vira prisao: a tela de entrada esconde o campo
 * quando a guia tem codigo, entao o valor errado fica reenviando para sempre.
 * O defeito era identico nos dois produtos.
 */
describe('esquecer so o codigo', () => {
  it('apaga o codigo e preserva telefone e nome', () => {
    guardarIdentidade({ telefone: '11987654321', nome: 'Leandro', codigo: 'IARADEMI' })

    esquecerCodigo()

    const depois = identidadeInicial()
    expect(depois.codigo).toBe('')
    expect(depois.telefone).toBe('11987654321')
    expect(depois.nome).toBe('Leandro')
  })

  it('nao atrapalha quem recebe um link novo da empresa', () => {
    guardarIdentidade({ telefone: '11987654321', nome: '', codigo: 'IARADEMI' })
    esquecerCodigo()

    irPara('?codigo=IARADEMO')

    expect(identidadeInicial().codigo).toBe('IARADEMO')
  })
})
