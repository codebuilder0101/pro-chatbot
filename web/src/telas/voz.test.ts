/**
 * Testes do modo so' de voz.
 *
 * Tres coisas aqui valem o arquivo, porque errar qualquer uma delas custa
 * dinheiro ou deixa a tela travada sem erro nenhum:
 *
 *   1. O modo escolhido tem de virar o motor certo no corpo do pedido. Se
 *      `voz` nao chegar, o servidor despacha para o worker com avatar de
 *      video e o modo barato cobra o preco do caro, calado.
 *
 *   2. No subdominio de voz nao pode existir botao de video. O endereco nao
 *      serve video, entao oferecer seria mentira.
 *
 *   3. O circulo de espera depende da FASE, nao da faixa de video. Esta tela
 *      e reaproveitada entre conversas de proposito, para nao recriar o
 *      <video> e piscar preto. Amarrando o circulo a faixa, uma conversa por
 *      voz terminava com ele escondido e a conversa por video seguinte
 *      comecava sem circulo, parada no retrato. Esse defeito existiu.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'

import { ESTADO_INICIAL, type Estado } from '../estado'
import { telaChamada } from './chamada'
import { telaInicio } from './inicio'

function comEstado(parte: Partial<Estado>): Estado {
  return { ...ESTADO_INICIAL, ...parte }
}

const acoes = {
  aoAlternarMudo: vi.fn(),
  aoEncerrar: vi.fn(),
  aoLiberarAudio: vi.fn(),
}

function rotulos(el: Element): (string | null)[] {
  return [...el.querySelectorAll('button')]
    .filter((b) => !b.hidden)
    .map((b) => b.textContent)
}

afterEach(() => {
  vi.resetModules()
  vi.restoreAllMocks()
})

describe('escolha do modo na tela inicial', () => {
  it('oferece video e voz no endereco principal', () => {
    const escolhas: string[] = []
    const tela = telaInicio({
      aoComecar: (modo) => escolhas.push(modo),
      aoTrocarTelefone: vi.fn(),
    })

    expect(rotulos(tela.el)).toContain('Conversar com video')
    expect(rotulos(tela.el)).toContain('Conversar so por voz')

    const botoes = [...tela.el.querySelectorAll('button')]
    botoes.find((b) => b.textContent === 'Conversar com video')!.click()
    botoes.find((b) => b.textContent === 'Conversar so por voz')!.click()
    expect(escolhas).toEqual(['video', 'voz'])
  })

  it('trava os dois botoes enquanto o pedido esta no ar', () => {
    // Sem isto, quem clica em video e nao ve resposta na hora clica na voz
    // logo depois, e o servidor abre duas sessoes reservando minutos cada.
    const tela = telaInicio({ aoComecar: vi.fn(), aoTrocarTelefone: vi.fn() })
    tela.atualizar(comEstado({ fase: 'inicio', carregando: true }))

    const travados = [...tela.el.querySelectorAll('button')].filter(
      (b) => !b.hidden && b.disabled,
    )
    expect(travados).toHaveLength(2)
  })

  it('no subdominio de voz nao mostra video nem fala de modo', async () => {
    vi.doMock('../config', async () => ({
      ...(await vi.importActual<typeof import('../config')>('../config')),
      VOZ_FIXA: true,
    }))

    const { telaInicio: telaFixa } = await import('./inicio')
    const escolhas: string[] = []
    const tela = telaFixa({
      aoComecar: (modo) => escolhas.push(modo),
      aoTrocarTelefone: vi.fn(),
    })

    const visiveis = rotulos(tela.el)
    expect(visiveis).not.toContain('Conversar com video')
    expect(visiveis).not.toContain('Conversar so por voz')
    expect(visiveis).toContain('Conversar com a IARA')

    const botoes = [...tela.el.querySelectorAll('button')]
    botoes.find((b) => b.textContent === 'Conversar com a IARA')!.click()
    expect(escolhas).toEqual(['voz'])
  })
})

describe('tela da chamada sem video', () => {
  it('para o circulo quando a conversa fica ativa sem faixa de video', () => {
    const tela = telaChamada(acoes)
    const girando = () => tela.el.querySelector<HTMLElement>('.girando')!
    const retrato = () => tela.el.querySelector<HTMLElement>('.palco img')!

    tela.atualizar(comEstado({ fase: 'esperandoAvatar', modo: 'voz' }))
    expect(girando().hidden).toBe(false)

    tela.atualizar(comEstado({ fase: 'ativa', modo: 'voz' }))
    expect(girando().hidden).toBe(true)
    // O retrato fica: e o rosto dela parado, que e o que este modo oferece.
    expect(retrato().hidden).toBe(false)
  })

  it('volta a mostrar o circulo numa conversa por video depois de uma por voz', () => {
    // A tela e a mesma instancia entre conversas. Ver o cabecalho.
    const tela = telaChamada(acoes)
    const girando = () => tela.el.querySelector<HTMLElement>('.girando')!

    tela.atualizar(comEstado({ fase: 'ativa', modo: 'voz' }))
    expect(girando().hidden).toBe(true)

    tela.atualizar(comEstado({ fase: 'esperandoAvatar', modo: 'video' }))
    expect(girando().hidden).toBe(false)
  })

  it('mostra o circulo ao reconectar nos dois modos', () => {
    const tela = telaChamada(acoes)
    const girando = () => tela.el.querySelector<HTMLElement>('.girando')!

    for (const modo of ['voz', 'video'] as const) {
      tela.atualizar(comEstado({ fase: 'ativa', modo }))
      tela.atualizar(comEstado({ fase: 'reconectando', modo }))
      expect(girando().hidden).toBe(false)
    }
  })
})

describe('o modo no pedido da sessao', () => {
  function espiaoDeFetch(): Record<string, unknown>[] {
    const corpos: Record<string, unknown>[] = []
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      corpos.push(JSON.parse(init.body))
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({
          livekit_url: 'wss://exemplo',
          token: 'token',
          room: 'session-1',
          expires_in_s: 60,
        }),
      }
    })
    return corpos
  }

  it('o modo de voz pede o motor de voz', async () => {
    const corpos = espiaoDeFetch()
    const { pedirSessao } = await import('../api')

    await pedirSessao({ telefone: '66996732359', nome: '', codigo: 'X', modo: 'voz' })

    expect(corpos[0]!.avatar_engine).toBe('voz')
    // A identidade nao pode se perder no caminho novo: o fluxo do n8n procura
    // a pessoa pelo telefone em toda mensagem.
    expect(corpos[0]!.telefone).toBe('66996732359')
  })

  it('o modo de video nao forca motor nenhum', async () => {
    // Vazio em producao: quem decide o motor de video e o servidor. Valor
    // aqui so' aparece nos builds de comparacao entre os dois avatares.
    const corpos = espiaoDeFetch()
    const { pedirSessao } = await import('../api')

    await pedirSessao({ telefone: '66996732359', nome: '', codigo: 'X', modo: 'video' })

    expect(corpos[0]!.avatar_engine).toBe('')
  })
})
