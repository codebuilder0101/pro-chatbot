/**
 * O que este arquivo protege e' o som sair.
 *
 * Em 27/11/2026 o produto foi para producao mudo, porque a faixa era assinada
 * mas nunca presa a um elemento. Nenhum teste existente podia pegar isso: a
 * tela ficava perfeita, o console limpo e o servidor feliz.
 *
 * Estes casos rodam contra uma faixa de mentira em vez do SDK, de proposito.
 * Mockar o modulo `livekit-client` nao funciona nesta maquina, porque o pool
 * `vmThreads`, que e' o unico que roda aqui, nao aplica `vi.mock`. Ver o
 * comentario no vitest.config.ts. Testar a unidade por fora do SDK vale mais
 * do que nao testar.
 */

import { beforeEach, describe, expect, it } from 'vitest'

import { prenderAudio, soltarAudio, type FaixaTocavel } from './audioRemoto'

/** Faixa de mentira com a mesma superficie que usamos do SDK. */
class FaixaFalsa implements FaixaTocavel {
  readonly presos: HTMLMediaElement[] = []
  readonly soltos: HTMLMediaElement[] = []
  falharAoSoltar = false

  attach(): HTMLMediaElement {
    const elemento = document.createElement('audio')
    this.presos.push(elemento)
    return elemento
  }

  detach(elemento: HTMLMediaElement): void {
    if (this.falharAoSoltar) throw new Error('faixa ja encerrada pelo SDK')
    this.soltos.push(elemento)
  }
}

describe('prenderAudio', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it('prende a faixa num elemento', () => {
    const faixa = new FaixaFalsa()
    prenderAudio(faixa)
    expect(faixa.presos).toHaveLength(1)
  })

  it('poe o elemento dentro do documento, senao o iPhone nao toca', () => {
    const faixa = new FaixaFalsa()
    const { elemento } = prenderAudio(faixa)
    expect(document.body.contains(elemento)).toBe(true)
  })

  it('liga o autoplay e o playsinline', () => {
    const faixa = new FaixaFalsa()
    const { elemento } = prenderAudio(faixa)
    expect(elemento.autoplay).toBe(true)
    expect(elemento.hasAttribute('playsinline')).toBe(true)
  })

  it('deixa o elemento invisivel, porque nao ha controle para a pessoa', () => {
    const faixa = new FaixaFalsa()
    const { elemento } = prenderAudio(faixa)
    expect(elemento.style.display).toBe('none')
  })

  it('devolve o par faixa e elemento, para dar para soltar depois', () => {
    const faixa = new FaixaFalsa()
    const preso = prenderAudio(faixa)
    expect(preso.faixa).toBe(faixa)
    expect(preso.elemento).toBe(faixa.presos[0])
  })
})

describe('soltarAudio', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it('solta a faixa e tira o elemento do documento', () => {
    const faixa = new FaixaFalsa()
    const preso = prenderAudio(faixa)
    const elemento = preso.elemento

    expect(soltarAudio(preso)).toBeNull()

    expect(faixa.soltos).toContain(elemento)
    expect(document.body.contains(elemento)).toBe(false)
  })

  it('aguenta ser chamado com nada', () => {
    expect(soltarAudio(null)).toBeNull()
  })

  it('tira o elemento mesmo se o SDK recusar o detach', () => {
    const faixa = new FaixaFalsa()
    faixa.falharAoSoltar = true
    const preso = prenderAudio(faixa)

    // Faixa ja' encerrada pelo SDK e' comum numa queda de rede. Se a excecao
    // escapasse, o elemento ficaria no documento tocando por cima da conversa
    // seguinte.
    expect(() => soltarAudio(preso)).not.toThrow()
    expect(document.querySelectorAll('audio')).toHaveLength(0)
  })

  it('nao deixa dois tocando ao mesmo tempo no ciclo soltar e prender', () => {
    const primeira = new FaixaFalsa()
    const segunda = new FaixaFalsa()

    let atual = prenderAudio(primeira)
    expect(document.querySelectorAll('audio')).toHaveLength(1)

    atual = soltarAudio(atual) ?? prenderAudio(segunda)
    // `soltarAudio` devolve null, entao o `??` prende a segunda.
    expect(document.querySelectorAll('audio')).toHaveLength(1)
    expect(atual.faixa).toBe(segunda)
  })
})
