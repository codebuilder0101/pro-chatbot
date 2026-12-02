/**
 * Tela da chamada.
 *
 * Nao existe elemento <video> aqui, e e' por isso que esta tela e' bem mais
 * simples que a do avatar de video: la', metade do codigo existia para
 * prender e soltar a faixa sem recriar o elemento, porque recriar o <video>
 * no meio da conversa custa um piscar preto e uma renegociacao.
 *
 * O que sobra e' um retrato, um halo que pulsa enquanto ela fala, e um rotulo
 * de estado. Esse rotulo carrega mais peso do que carregava no video: sem
 * boca se mexendo, ele e' a unica confirmacao visual de que alguem esta do
 * outro lado.
 *
 * A espera ate a IARA entrar era o pior pedaco desta tela: fundo parado,
 * silencio, e um rodopio de 26px como unico sinal de vida. Era tao ruim que
 * precisou de uma pilula de "esta demorando mais que o normal" para nao
 * parecer travada. Agora essa espera e' a abertura: as particulas se juntam e
 * o rosto dela se forma. Ver `src/retratoReveal.ts`.
 */

import type { Estado } from '../estado'
import { retratoReveal } from '../retratoReveal'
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
  // As mesmas frases do avatar de video, de proposito: quando o cliente
  // relata "travou em Chamando a IARA", tem de apontar para o mesmo lugar
  // nos dois produtos.
  if (estado.fase === 'conectando') return 'Conectando'
  if (estado.fase === 'reconectando') return 'Reconectando'
  if (estado.fase === 'esperandoIara') return 'Chamando a IARA'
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

  const retrato = retratoReveal()
  const girando = h('div', { class: 'girando' })

  const halo = h('div', { class: 'halo' })
  // A ordem importa: o rodopio vem depois do retrato porque o CSS o apaga
  // durante a abertura com um seletor de irmao seguinte.
  const palco = h('div', { class: 'palco' }, halo, retrato.el, girando)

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

  // A tela da chamada fica em cache e e' reusada em toda ligacao, entao
  // "montou" nao serve de gatilho. O gatilho e' a entrada em `conectando`,
  // que e' por onde toda ligacao comeca. `reconectando` de proposito nao
  // dispara: refazer a abertura no meio de uma conversa sugeriria que a
  // ligacao recomecou do zero, que e' justamente o que nao aconteceu.
  let faseAnterior: Estado['fase'] | null = null

  return {
    el,
    atualizar(estado: Estado) {
      if (estado.fase === 'conectando' && faseAnterior !== 'conectando') retrato.revelar()
      faseAnterior = estado.fase

      texto(tempo, cronometro(estado.segundos))

      if (estado.aviso) {
        texto(pilula, estado.aviso)
        mostrar(pilula, true)
      } else {
        mostrar(pilula, false)
      }

      // O circulo quer dizer "esperando a IARA", e quem decide isso e' a
      // fase. Nao ha faixa de video de onde deduzir.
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
