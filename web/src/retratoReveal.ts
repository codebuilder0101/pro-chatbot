/**
 * O retrato da IARA, que pode se formar a partir de particulas douradas.
 *
 * **O que e' isto.** Em 01/12/2026 o cliente pediu um video de abertura de
 * uns tres segundos, "exatamente onde e' o rosto da Iara", e mandou o video
 * que queria: particulas douradas que giram, se juntam e viram um rosto.
 *
 * **A armadilha, e e' o motivo de este arquivo existir.** O rosto que se
 * forma no video **nao e' o da IARA**. E' outra mulher, outro cabelo, outro
 * fundo. Tocar o video inteiro trocaria a identidade dela na frente da
 * pessoa, num produto cujo valor inteiro e' a pessoa confiar em quem esta'
 * do outro lado. Por isso o video foi cortado em 5,9s do original, **ainda
 * na fase de particulas**, antes de qualquer traco de rosto ficar legivel, e
 * quem aparece quando as particulas se dissipam e' o retrato de verdade.
 *
 * Em termos de montagem: o retrato esta' sempre la', por baixo, coberto por
 * um veu escuro. O video entra por cima com `mix-blend-mode: screen`, que
 * joga fora o preto do fundo e deixa so' o brilho das particulas. O veu se
 * dissolve junto com elas. O efeito e' a IARA se formando a partir da luz, e
 * nao um corte de um rosto para outro.
 *
 * **Por que a animacao e' CSS e nao o tempo do video.** Se a rede engasgar, o
 * video trava; o `ended` nunca chega e a pessoa fica olhando um veu preto.
 * Com a animacao no CSS, o veu abre no prazo de qualquer jeito e o pior caso
 * vira um retrato parado, que e' exatamente o que havia antes desta funcao
 * existir. O estado padrao do componente, sem classe nenhuma, ja' e' o
 * retrato limpo: toda falha cai nele sozinha.
 */

import { h } from './ui'

const FOTO = '/iara-avatar.webp'
const VIDEO = '/iara-reveal.mp4'

/**
 * Duracao da abertura.
 *
 * Tem de bater com a dos `@keyframes` em `estilo.css`. Aqui ela serve so'
 * para o relogio de seguranca, que e' quem desarma a animacao quando o
 * `animationend` nao vem, por exemplo se a tela for trocada no meio.
 */
export const DURACAO_MS = 3300

export interface RetratoReveal {
  /** O elemento para por na tela. Ja' vem com o retrato dentro. */
  el: HTMLElement
  /**
   * Toca a abertura uma vez.
   *
   * Nao faz nada se ja' estiver tocando, se a pessoa pediu menos movimento,
   * ou se o navegador recusar o autoplay. Em todos esses casos o que fica na
   * tela e' o retrato parado.
   */
  revelar(): void
  /** Verdadeiro enquanto as particulas estao na tela. */
  readonly animando: boolean
}

export interface OpcoesRetrato {
  /** Classe extra para o elemento de fora, ex.: `retrato`. */
  classe?: string
  /** Lado em px, quando o tamanho vem do HTML e nao do CSS. */
  lado?: number
}

function querMenosMovimento(): boolean {
  // Em jsdom nao existe `matchMedia`, e nesse caso animar e' o certo: e' o
  // que deixa os testes exercitarem o caminho que importa.
  if (typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches === true
}

export function retratoReveal(opcoes: OpcoesRetrato = {}): RetratoReveal {
  const medidas: Record<string, string> = opcoes.lado
    ? { width: String(opcoes.lado), height: String(opcoes.lado) }
    : {}

  const foto = h('img', { class: 'reveal-foto', src: FOTO, alt: '', ...medidas })
  const veu = h('div', { class: 'reveal-veu' })

  const video = h('video', {
    class: 'reveal-video',
    src: VIDEO,
    preload: 'auto',
    playsinline: '',
    'aria-hidden': 'true',
    tabindex: '-1',
  })
  // Propriedades, e nao so' atributos: `muted` como atributo sozinho nao e'
  // respeitado por todo iOS, e sem mudo o autoplay e' barrado em todo lugar.
  video.muted = true
  video.loop = false
  video.controls = false
  video.disablePictureInPicture = true

  const classe = ['retrato-reveal', opcoes.classe].filter(Boolean).join(' ')
  const el = h('div', { class: classe }, foto, veu, video)

  let animando = false
  let relogio: number | null = null

  function terminar(): void {
    if (!animando) return
    animando = false
    if (relogio !== null) {
      clearTimeout(relogio)
      relogio = null
    }
    el.classList.remove('revelando')
    try {
      video.pause()
    } catch {
      // Elemento ja' descartado pelo navegador. Nao ha o que pausar.
    }
  }

  // Quem manda no fim e' o veu, nao o video: e' o veu que decide quando o
  // rosto dela esta' totalmente a' mostra.
  veu.addEventListener('animationend', terminar)

  function comecar(): void {
    if (!animando) return
    el.classList.add('revelando')
    // Se a tela for trocada no meio, a animacao morre sem `animationend` e o
    // componente ficaria travado em "animando" para sempre.
    relogio = window.setTimeout(terminar, DURACAO_MS + 800)
  }

  function revelar(): void {
    if (animando) return
    if (querMenosMovimento()) return

    animando = true
    el.classList.remove('revelando')

    try {
      video.currentTime = 0
    } catch {
      // Ainda sem metadados. Comeca do zero de qualquer forma.
    }

    let tocando: Promise<void> | undefined
    try {
      tocando = video.play()
    } catch {
      tocando = undefined
    }

    if (tocando && typeof tocando.then === 'function') {
      tocando.then(comecar, () => {
        // Autoplay barrado, modo de pouca bateria no iPhone, ou falha de
        // decodificacao. Nada a fazer: o retrato parado ja' esta' na tela.
        animando = false
      })
    } else {
      // Navegador antigo sem promessa em `play()`, ou jsdom.
      comecar()
    }
  }

  return {
    el,
    revelar,
    get animando() {
      return animando
    },
  }
}

/*
 * A abertura e' uma so' por carregamento da pagina.
 *
 * As duas primeiras telas, entrada e inicio, tem o mesmo retrato, e qual
 * delas aparece primeiro depende de a guia ja' conhecer o telefone. Quem
 * chega sem telefone ve a abertura na tela de entrada; quem recarregou ve na
 * tela inicial. A que vier depois mostra o retrato parado, porque repetir a
 * animacao a cada troca de tela cansa e, pior, atrapalha quem clicou em
 * "Trocar telefone" e so' quer corrigir o numero.
 *
 * A chamada nao passa por aqui: la' a abertura toca em toda ligacao, porque
 * la' ela nao e' enfeite, e' o que preenche a espera ate a IARA entrar.
 */
let aberturaFeita = false

/** Verdadeiro uma unica vez por carregamento, para quem perguntar primeiro. */
export function reivindicarAbertura(): boolean {
  if (aberturaFeita) return false
  aberturaFeita = true
  return true
}

/** So' para os testes: devolve a abertura para o estado de pagina nova. */
export function esquecerAbertura(): void {
  aberturaFeita = false
}
