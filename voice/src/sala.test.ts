/**
 * O desvio que tira a pessoa do laco de codigo recusado.
 *
 * Em dezembro de 2026 o cliente passou cinco dias sem conseguir entrar. Ele
 * digitou o codigo errado uma vez no celular; o codigo foi guardado na guia
 * antes de o servidor opinar, a tela de entrada passou a esconder o campo
 * (codigo guardado significa "veio no link da empresa") e a tela de falha so'
 * oferece "Tentar de novo", que reenviava o mesmo codigo. Oito recusas
 * identicas no log do servidor, todas `motivo=codigo desconhecido`.
 *
 * O conserto e' uma regra so': **403 nao cai na tela de falha**. O token
 * server nao devolve 403 por mais nada alem de codigo recusado, entao esse
 * status manda a pessoa de volta para a entrada, com o campo aberto.
 *
 * Aqui so' se testa esse desvio. Tudo que vem depois do token exige a sala do
 * LiveKit de verdade e nao cabe num jsdom.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ESTADO_INICIAL, Loja } from './estado'
import { Sala } from './sala'
import { CHAVE_CODIGO } from './config'

/** Resposta do nosso token server, como o navegador a entrega. */
function resposta(status: number, corpo: unknown): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function lojaComCodigo(codigo: string): Loja {
  return new Loja({
    ...ESTADO_INICIAL,
    fase: 'inicio',
    telefone: '66996732359',
    nome: 'Leandro',
    codigo,
  })
}

beforeEach(() => {
  sessionStorage.clear()

  // jsdom nao tem `MediaStream`, e o livekit-client monta uma assim que
  // recebe a faixa. Sem este minimo o teste passa mas deixa duas promessas
  // rejeitadas soltas, que escondem erro de verdade no proximo teste.
  if (!('MediaStream' in globalThis)) {
    vi.stubGlobal(
      'MediaStream',
      class {
        private readonly faixas: unknown[]
        constructor(faixas: unknown[] = []) {
          this.faixas = faixas
        }
        getTracks(): unknown[] {
          return this.faixas
        }
        getAudioTracks(): unknown[] {
          return this.faixas
        }
        addTrack(): void {}
        removeTrack(): void {}
      },
    )
  }

  // O microfone vem antes do token em `iniciar()`. Sem uma faixa de mentira
  // o teste nunca chegaria no pedido de sessao, que e' o que importa aqui.
  vi.stubGlobal('navigator', {
    ...navigator,
    mediaDevices: {
      getUserMedia: vi.fn(async () => ({
        getTracks: () => [faixaFalsa()],
        getAudioTracks: () => [faixaFalsa()],
      })),
      enumerateDevices: vi.fn(async () => []),
    },
  })
})

function faixaFalsa(): unknown {
  return {
    kind: 'audio',
    id: 'fake',
    label: 'fake',
    enabled: true,
    readyState: 'live',
    stop: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    getSettings: () => ({ deviceId: 'fake' }),
    getConstraints: () => ({}),
    clone: () => faixaFalsa(),
  }
}

describe('codigo recusado pelo servidor', () => {
  it('devolve a pessoa para a entrada em vez de prende-la na tela de falha', async () => {
    const loja = lojaComCodigo('M2G7X7DI')
    sessionStorage.setItem(CHAVE_CODIGO, 'M2G7X7DI')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        resposta(403, {
          detail: 'Codigo de acesso invalido ou sem saldo. Referencia 3BTJYA.',
        }),
      ),
    )

    await new Sala(loja).iniciar()

    expect(loja.atual.fase).toBe('entrada')
    expect(loja.atual.codigoRecusado).toBe(true)
    expect(loja.atual.erro).toMatch(/3BTJYA/)
  })

  it('apaga o codigo da guia, senao o campo continuaria escondido', async () => {
    // A parte do conserto que e' facil esquecer. Mandar a pessoa para a
    // entrada nao basta: se o codigo recusado continuar guardado, a tela
    // esconde o campo de novo e ela volta para o mesmo laco.
    const loja = lojaComCodigo('M2G7X7DI')
    sessionStorage.setItem(CHAVE_CODIGO, 'M2G7X7DI')
    vi.stubGlobal('fetch', vi.fn(async () => resposta(403, { detail: 'recusado' })))

    await new Sala(loja).iniciar()

    expect(sessionStorage.getItem(CHAVE_CODIGO)).toBeFalsy()
  })

  it('nao apaga o codigo quando a culpa e do servidor', async () => {
    const loja = lojaComCodigo('M2G7X7DY')
    sessionStorage.setItem(CHAVE_CODIGO, 'M2G7X7DY')
    vi.stubGlobal('fetch', vi.fn(async () => resposta(503, { detail: 'fora do ar' })))

    await new Sala(loja).iniciar()

    expect(sessionStorage.getItem(CHAVE_CODIGO)).toBe('M2G7X7DY')
  })

  it('mantem a tela de falha para o que nao e culpa do codigo', async () => {
    const loja = lojaComCodigo('M2G7X7DY')
    vi.stubGlobal('fetch', vi.fn(async () => resposta(503, { detail: 'fora do ar' })))

    await new Sala(loja).iniciar()

    expect(loja.atual.fase).toBe('falhou')
    expect(loja.atual.codigoRecusado).toBe(false)
  })
})
