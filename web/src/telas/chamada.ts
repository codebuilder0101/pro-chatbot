/**
 * Tela da chamada, equivalente a `CallScreen.kt`.
 *
 * O elemento <video> e criado UMA vez e nunca recriado. Recriar o video
 * significa `srcObject` novo, renegociacao e um piscar preto no meio da
 * conversa. Por isso a faixa e presa e solta com `attach` e `detach`, em vez
 * de a tela ser remontada.
 */

import type { Estado } from '../estado'
import { cronometro, h, mostrar, texto, type Tela } from '../ui'

const ICONE_MIC =
  'M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V22h2v-3.08A7 7 0 0 0 19 12h-2Z'
const ICONE_MIC_CORTADO =
  'M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V22h2v-3.08A7 7 0 0 0 19 12h-2ZM3.3 2.3 2 3.6 20.4 22l1.3-1.3L3.3 2.3Z'
const ICONE_DESLIGAR =
  'M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85a.98.98 0 0 1-1.35-.03l-1.9-1.9a.96.96 0 0 1 0-1.4C4.4 9.4 8 8 12 8s7.6 1.4 11.07 4.34c.4.39.4 1.02.01 1.4l-1.9 1.9a.98.98 0 0 1-1.35.04 11.9 11.9 0 0 0-2.66-1.86.99.99 0 0 1-.56-.9v-3.1A16.2 16.2 0 0 0 12 9Z'

function icone(caminho: string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.setAttribute('d', caminho)
  svg.append(path)
  return svg
}

function rotuloDoEstado(estado: Estado): string {
  if (estado.fase === 'conectando') return 'Conectando'
  if (estado.fase === 'reconectando') return 'Reconectando'
  if (estado.fase === 'esperandoAvatar') return 'Chamando a IARA'
  if (estado.agente === 'pensando') return 'Pensando'
  if (estado.agente === 'falando') return 'Falando'
  return 'Ouvindo'
}

export function telaChamada(acoes: {
  aoAlternarMudo: () => void
  aoEncerrar: () => void
  aoLiberarAudio: () => void
}): Tela<Estado> {
  const tempo = h('span', { class: 'topo-tempo' }, '00:00')

  const pilula = h('span', { class: 'pilula', role: 'status' })
  mostrar(pilula, false)

  const topo = h(
    'div',
    { class: 'topo' },
    h('span', { class: 'topo-marca' }, 'IARA'),
    tempo,
    pilula,
  )

  // `muted` no elemento e de proposito: o audio da IARA chega numa faixa
  // separada, que o SDK toca sozinho. Com o video mudo, o autoplay nunca e
  // recusado e a imagem aparece mesmo quando o som ainda esta travado pela
  // politica do navegador.
  const video = h('video', {
    autoplay: 'autoplay',
    playsinline: 'playsinline',
    muted: 'muted',
    'aria-label': 'Video da IARA',
  })
  video.muted = true
  mostrar(video, false)

  // Enquanto o motor de avatar nao publica video, mostramos a foto em vez de
  // um circulo vazio. E imagem parada: o rosto que fala vem da faixa.
  const retrato = h('img', { src: '/iara-avatar.webp', alt: '' })
  const girando = h('div', { class: 'girando' })

  const halo = h('div', { class: 'halo' })
  const palco = h('div', { class: 'palco' }, halo, video, retrato, girando)

  const rotulo = h('p', { class: 'estado', role: 'status' }, 'Conectando')

  const liberarAudio = h(
    'button',
    { class: 'aviso-audio', type: 'button' },
    'Toque para ouvir a IARA',
  )
  liberarAudio.addEventListener('click', acoes.aoLiberarAudio)
  mostrar(liberarAudio, false)

  const botaoMic = h('button', {
    class: 'botao-redondo',
    type: 'button',
    'aria-label': 'Mudo',
  })
  botaoMic.append(icone(ICONE_MIC))
  botaoMic.addEventListener('click', acoes.aoAlternarMudo)

  const botaoFim = h('button', {
    class: 'botao-redondo botao-redondo--encerrar',
    type: 'button',
    'aria-label': 'Encerrar',
  })
  botaoFim.append(icone(ICONE_DESLIGAR))
  botaoFim.addEventListener('click', acoes.aoEncerrar)

  const el = h(
    'section',
    { class: 'tela tela--chamada' },
    topo,
    h('div', { class: 'coluna' }, palco, rotulo, liberarAudio),
    h('div', { class: 'controles' }, botaoMic, botaoFim),
  )

  let faixaPresa: unknown = null

  return {
    el,
    atualizar(estado: Estado) {
      texto(tempo, cronometro(estado.segundos))

      if (estado.aviso) {
        texto(pilula, estado.aviso)
        mostrar(pilula, true)
      } else {
        mostrar(pilula, false)
      }

      // Prende e solta a faixa sem tocar no elemento. O retrato sai de cena
      // quando ha video, porque e o video que toma o lugar dele.
      if (estado.faixaAvatar && faixaPresa !== estado.faixaAvatar) {
        estado.faixaAvatar.attach(video)
        faixaPresa = estado.faixaAvatar
        mostrar(video, true)
        mostrar(retrato, false)
      } else if (!estado.faixaAvatar && faixaPresa) {
        ;(faixaPresa as { detach: (el: HTMLMediaElement) => void }).detach(video)
        faixaPresa = null
        mostrar(video, false)
        mostrar(retrato, true)
      }

      // O circulo quer dizer "esperando a IARA", e quem decide isso e a fase,
      // nao a presenca da faixa de video. Duas razoes para estar fora dos
      // ramos acima.
      //
      // No modo so' de voz nunca existe faixa, entao nenhum dos dois ramos
      // roda e o circulo giraria para sempre.
      //
      // E esta tela e reaproveitada entre conversas, de proposito: recriar o
      // <video> custa um piscar preto. Com o circulo amarrado aos ramos, uma
      // conversa por voz terminava com ele escondido e a conversa por video
      // seguinte comecava sem circulo nenhum, parada no retrato.
      mostrar(girando, estado.fase !== 'ativa')

      palco.classList.toggle('palco--falando', estado.agente === 'falando')
      texto(rotulo, rotuloDoEstado(estado))
      mostrar(liberarAudio, estado.audioBloqueado)

      botaoMic.classList.toggle('botao-redondo--mudo', !estado.micAtivo)
      botaoMic.setAttribute('aria-label', estado.micAtivo ? 'Mudo' : 'Ativar microfone')
      botaoMic.replaceChildren(icone(estado.micAtivo ? ICONE_MIC : ICONE_MIC_CORTADO))
    },
  }
}
