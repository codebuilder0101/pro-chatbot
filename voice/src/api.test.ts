/**
 * O que este arquivo protege e' dinheiro.
 *
 * O token server escolhe o worker pelo campo `avatar_engine`. Se ele nao
 * chegar como `voz`, o pedido cai no worker com avatar de video: a conversa
 * acontece normalmente, a pessoa nao ve diferenca nenhuma, e o minuto e'
 * cobrado pelo preco do caro. E' a falha mais silenciosa que este produto
 * pode ter, entao e' a primeira coisa testada.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'

import { ErroDeServidor, pedirSessao } from './api'

interface Enviado {
  telefone?: string
  nome?: string
  access_code?: string
  avatar_engine?: string
}

function fetchFalso(resposta: {
  ok?: boolean
  status?: number
  corpo?: unknown
  cabecalhos?: Record<string, string>
}): Enviado[] {
  const enviados: Enviado[] = []
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    enviados.push(JSON.parse(init.body) as Enviado)
    return {
      ok: resposta.ok ?? true,
      status: resposta.status ?? 200,
      headers: { get: (nome: string) => resposta.cabecalhos?.[nome] ?? null },
      json: async () =>
        resposta.corpo ?? {
          livekit_url: 'wss://exemplo',
          token: 'token',
          room: 'session-1',
          expires_in_s: 60,
        },
    }
  })
  return enviados
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('o motor pedido ao servidor', () => {
  it('e sempre voz', async () => {
    const enviados = fetchFalso({})

    await pedirSessao({ telefone: '66996732359', nome: 'Ana', codigo: 'ABCD2345' })

    expect(enviados[0]!.avatar_engine).toBe('voz')
  })

  it('leva telefone, nome e codigo sem perder nada no caminho', async () => {
    // O fluxo do n8n procura a pessoa pelo telefone em toda mensagem. Sem
    // ele a IARA conversa com um desconhecido e o historico nao fecha.
    const enviados = fetchFalso({})

    await pedirSessao({ telefone: '66996732359', nome: 'Ana', codigo: 'ABCD2345' })

    expect(enviados[0]).toMatchObject({
      telefone: '66996732359',
      nome: 'Ana',
      access_code: 'ABCD2345',
      avatar_engine: 'voz',
    })
  })
})

describe('erros do servidor viram frase para a tela', () => {
  it('mostra o texto do servidor quando o codigo e recusado', async () => {
    // O 403 e' o caso que a pessoa resolve sozinha, falando com quem passou
    // o codigo, entao o texto do servidor e' melhor do que um nosso.
    fetchFalso({
      ok: false,
      status: 403,
      corpo: { detail: 'Codigo de acesso invalido ou sem saldo.' },
    })

    await expect(
      pedirSessao({ telefone: '66996732359', nome: '', codigo: 'NAOEXISTE' }),
    ).rejects.toThrow('Codigo de acesso invalido ou sem saldo.')
  })

  it('guarda o Retry-After do freio de sessoes', async () => {
    fetchFalso({
      ok: false,
      status: 429,
      corpo: { detail: 'Espere um pouco antes de tentar de novo.' },
      cabecalhos: { 'Retry-After': '20' },
    })

    const erro = await pedirSessao({
      telefone: '66996732359',
      nome: '',
      codigo: 'ABCD2345',
    }).catch((e: unknown) => e)

    expect(erro).toBeInstanceOf(ErroDeServidor)
    expect((erro as ErroDeServidor).esperaS).toBe(20)
  })

  it('nao mostra texto cru de erro interno', async () => {
    // Um 500 pode trazer detalhe de servidor. A pessoa nao resolve nada com
    // isso e nos nao queremos publicar.
    fetchFalso({ ok: false, status: 500, corpo: { detail: 'Traceback: linha 42 em codes.py' } })

    await expect(
      pedirSessao({ telefone: '66996732359', nome: '', codigo: 'ABCD2345' }),
    ).rejects.toThrow('Nao consegui falar com o servidor.')
  })

  it('recusa resposta sem credencial de sala', async () => {
    // 200 com corpo incompleto ja' aconteceu com gateway no meio. Sem este
    // guarda, o cliente tentaria conectar com token vazio e falharia longe
    // da causa.
    fetchFalso({ corpo: { room: 'session-1' } })

    await expect(
      pedirSessao({ telefone: '66996732359', nome: '', codigo: 'ABCD2345' }),
    ).rejects.toThrow('sem credencial de sala')
  })

  it('traduz queda de rede', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch')
    })

    await expect(
      pedirSessao({ telefone: '66996732359', nome: '', codigo: 'ABCD2345' }),
    ).rejects.toThrow('Sem conexao com a internet. Confira a sua rede.')
  })
})
