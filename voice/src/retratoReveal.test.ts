/**
 * O que estes casos protegem.
 *
 * **Que o rosto dela esteja sempre la'.** A abertura e' enfeite; o retrato
 * nao e'. Toda falha possivel, autoplay barrado, codec recusado, rede caida,
 * pessoa que pediu menos movimento, tem de cair no retrato parado, que e'
 * exatamente o que existia antes desta funcao. Um bug que deixasse o veu
 * preto na tela esconderia a IARA atras de um circulo escuro, e a tela ja'
 * mentiu uma vez neste produto: em 27/11/2026 ele foi para producao mudo
 * com a tela perfeita. Ver `audioRemoto.test.ts`.
 *
 * **Que de' para tocar de novo.** A tela da chamada fica em cache e serve
 * todas as ligacoes. Se o componente travasse em "animando" depois da
 * primeira, a segunda ligacao voltaria a ser a espera muda e parada que esta
 * abertura existe para resolver.
 *
 * jsdom nao roda animacao de CSS, entao o `animationend` e' disparado na mao.
 * Isso e' aceitavel porque quem dispara de verdade e' o navegador no fim dos
 * `@keyframes`, e o que esta sob teste e' o que o componente faz quando ele
 * chega, nao o CSS.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  DURACAO_MS,
  esquecerAbertura,
  reivindicarAbertura,
  retratoReveal,
} from './retratoReveal'

/** Termina a animacao como o navegador termina: pelo fim do veu. */
function terminarAnimacao(el: HTMLElement): void {
  el.querySelector('.reveal-veu')!.dispatchEvent(new Event('animationend'))
}

function video(el: HTMLElement): HTMLVideoElement {
  return el.querySelector('video')!
}

beforeEach(() => {
  document.body.innerHTML = ''
  esquecerAbertura()
  HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve())
  HTMLMediaElement.prototype.pause = vi.fn()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('o retrato, antes de qualquer animacao', () => {
  it('ja mostra o rosto dela, porque e ele que tem de sobreviver a tudo', () => {
    const { el } = retratoReveal()
    const foto = el.querySelector<HTMLImageElement>('img.reveal-foto')!
    expect(foto.getAttribute('src')).toBe('/iara-avatar.webp')
  })

  it('nasce no estado final, sem a classe que anima', () => {
    const { el } = retratoReveal()
    expect(el.classList.contains('revelando')).toBe(false)
  })

  it('poe a classe pedida junto, para herdar o tamanho do circulo', () => {
    const { el } = retratoReveal({ classe: 'retrato', lado: 148 })
    expect(el.classList.contains('retrato-reveal')).toBe(true)
    expect(el.classList.contains('retrato')).toBe(true)
    expect(el.querySelector('img')!.getAttribute('width')).toBe('148')
  })
})

describe('o video da abertura', () => {
  it('e mudo de verdade, senao nenhum navegador deixa tocar sozinho', () => {
    // Como propriedade, e nao so' como atributo: o atributo sozinho nao
    // basta em todo iOS.
    expect(video(retratoReveal().el).muted).toBe(true)
  })

  it('toca embutido, senao o iPhone joga em tela cheia no meio da ligacao', () => {
    expect(video(retratoReveal().el).hasAttribute('playsinline')).toBe(true)
  })

  it('nao repete', () => {
    // Particulas girando sem parar atras de uma conversa seria um desastre:
    // a abertura tem de acabar e sair da frente.
    expect(video(retratoReveal().el).loop).toBe(false)
  })

  it('e decorativo e fora do caminho de quem usa teclado', () => {
    const v = video(retratoReveal().el)
    expect(v.getAttribute('aria-hidden')).toBe('true')
    expect(v.getAttribute('tabindex')).toBe('-1')
    expect(v.controls).toBe(false)
  })

  it('aponta para arquivo nosso, nunca para faixa remota', () => {
    const v = video(retratoReveal().el)
    expect(v.getAttribute('src')).toBe('/iara-reveal.mp4')
    expect(v.srcObject).toBeFalsy()
  })
})

describe('revelar', () => {
  it('toca o video e liga a animacao', async () => {
    const r = retratoReveal()
    r.revelar()
    await Promise.resolve()

    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1)
    expect(r.el.classList.contains('revelando')).toBe(true)
    expect(r.animando).toBe(true)
  })

  it('ignora o segundo pedido enquanto o primeiro corre', async () => {
    const r = retratoReveal()
    r.revelar()
    await Promise.resolve()
    r.revelar()
    await Promise.resolve()

    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1)
  })

  it('volta ao retrato limpo quando a animacao acaba', async () => {
    const r = retratoReveal()
    r.revelar()
    await Promise.resolve()

    terminarAnimacao(r.el)

    expect(r.el.classList.contains('revelando')).toBe(false)
    expect(r.animando).toBe(false)
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled()
  })

  it('toca de novo na ligacao seguinte, porque a tela e reaproveitada', async () => {
    const r = retratoReveal()

    r.revelar()
    await Promise.resolve()
    terminarAnimacao(r.el)

    r.revelar()
    await Promise.resolve()

    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2)
    expect(r.el.classList.contains('revelando')).toBe(true)
  })
})

describe('quando a abertura nao pode acontecer', () => {
  it('deixa o retrato a mostra se o navegador recusar o autoplay', async () => {
    HTMLMediaElement.prototype.play = vi.fn(() => Promise.reject(new Error('NotAllowedError')))

    const r = retratoReveal()
    r.revelar()
    await Promise.resolve()
    await Promise.resolve()

    // O veu nunca chega a cobrir o rosto dela.
    expect(r.el.classList.contains('revelando')).toBe(false)
    expect(r.animando).toBe(false)
  })

  it('tenta de novo depois de uma recusa, em vez de desistir para sempre', async () => {
    HTMLMediaElement.prototype.play = vi.fn(() => Promise.reject(new Error('NotAllowedError')))
    const r = retratoReveal()
    r.revelar()
    await Promise.resolve()
    await Promise.resolve()

    HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve())
    r.revelar()
    await Promise.resolve()

    expect(r.el.classList.contains('revelando')).toBe(true)
  })

  it('nao anima para quem pediu menos movimento', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((consulta: string) => ({
        matches: consulta.includes('prefers-reduced-motion'),
        media: consulta,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    )

    const r = retratoReveal()
    r.revelar()

    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled()
    expect(r.el.classList.contains('revelando')).toBe(false)
  })

  it('abre o veu sozinho se o animationend nunca chegar', async () => {
    // Acontece de verdade: trocar de tela no meio mata a animacao sem evento
    // nenhum. Sem o relogio de seguranca o componente ficaria preso em
    // "animando" e nunca mais tocaria.
    vi.useFakeTimers()

    const r = retratoReveal()
    r.revelar()
    await Promise.resolve()
    expect(r.animando).toBe(true)

    vi.advanceTimersByTime(DURACAO_MS + 1000)

    expect(r.animando).toBe(false)
    expect(r.el.classList.contains('revelando')).toBe(false)
  })
})

describe('reivindicarAbertura', () => {
  it('entrega a abertura a quem pedir primeiro, uma vez so por carregamento', () => {
    // As telas de entrada e inicio tem o mesmo retrato e qual delas aparece
    // primeiro depende de a guia ja conhecer o telefone. Repetir a animacao
    // na troca de tela atrasaria quem so quer corrigir o numero.
    expect(reivindicarAbertura()).toBe(true)
    expect(reivindicarAbertura()).toBe(false)
    expect(reivindicarAbertura()).toBe(false)
  })
})
