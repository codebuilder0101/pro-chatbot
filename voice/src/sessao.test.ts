/**
 * Identidade: telefone, nome e codigo da empresa.
 *
 * O caso que custou uma noite do cliente esta aqui no fim: este
 * armazenamento e' por ORIGEM. O codigo guardado no endereco do avatar de
 * video nao atravessa para o endereco de voz. Nao da' para testar duas
 * origens dentro de um jsdom so', entao o que se testa e' o que sobra: sem
 * codigo guardado e sem codigo no link, a pessoa tem de digitar.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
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

afterEach(() => {
  sessionStorage.clear()
})

describe('telefone', () => {
  it('formata enquanto a pessoa digita', () => {
    expect(formatarTelefone('6')).toBe('6')
    expect(formatarTelefone('66')).toBe('66')
    expect(formatarTelefone('669967')).toBe('(66) 9967')
    expect(formatarTelefone('6699673235')).toBe('(66) 9967-3235')
    expect(formatarTelefone('66996732359')).toBe('(66) 99673-2359')
  })

  it('ignora o que passar de onze digitos', () => {
    expect(formatarTelefone('669967323591234')).toBe('(66) 99673-2359')
  })

  it('aceita fixo de dez digitos e recusa menos que isso', () => {
    expect(telefoneValido('(11) 3456-7890')).toBe(true)
    expect(telefoneValido('(11) 3456-789')).toBe(false)
    expect(soDigitos('(66) 99673-2359')).toBe('66996732359')
  })
})

describe('de onde vem a identidade', () => {
  it('o codigo do link vence o que esta guardado', () => {
    // Se a empresa manda um link novo com outro codigo, e' esse que vale.
    // Senao a pessoa ficaria presa ao codigo antigo da guia sem entender.
    sessionStorage.setItem('iara.codigo', 'ANTIGO12')
    irPara('?codigo=NOVO4567')

    expect(identidadeInicial().codigo).toBe('NOVO4567')
    expect(sessionStorage.getItem('iara.codigo')).toBe('NOVO4567')
  })

  it('apaga o codigo da barra de endereco depois de guardar', () => {
    // Codigo de acesso no historico do navegador, num print de tela ou num
    // link reencaminhado viaja junto com quem nao deveria ter.
    irPara('?codigo=ABCD2345&telefone=66996732359')
    identidadeInicial()
    expect(location.search).toBe('')
  })

  it('usa o que a guia lembra quando o link nao traz nada', () => {
    guardarIdentidade({ telefone: '66996732359', nome: 'Ana', codigo: 'ABCD2345' })
    expect(identidadeInicial()).toEqual({
      telefone: '66996732359',
      nome: 'Ana',
      codigo: 'ABCD2345',
    })
  })

  it('sem link e sem nada guardado, nao inventa codigo nenhum', () => {
    // E' este o estado de quem abre o endereco de voz pela primeira vez,
    // inclusive quem ja' usava o avatar de video: o armazenamento e' por
    // origem e nao atravessa de um endereco para o outro.
    expect(identidadeInicial()).toEqual({ telefone: '', nome: '', codigo: '' })
  })

  it('trocar de telefone esquece a pessoa mas guarda o codigo da empresa', () => {
    // O codigo nao e' da pessoa. Apagar junto deixaria o proximo visitante
    // do mesmo computador sem conseguir entrar.
    guardarIdentidade({ telefone: '66996732359', nome: 'Ana', codigo: 'ABCD2345' })
    esquecerIdentidade()

    expect(identidadeInicial()).toEqual({ telefone: '', nome: '', codigo: 'ABCD2345' })
  })
})
