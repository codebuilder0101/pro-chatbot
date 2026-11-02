/**
 * Testes do estado e do carregamento inicial da pagina.
 *
 * O teste do roteador e um teste de fumaca de proposito: ele importa o
 * `main.ts`, que roda na hora, e confere que a primeira tela realmente
 * aparece. Nenhum type check pega uma tela que explode ao montar, e e' o
 * primeiro segundo da pagina que decide se a pessoa continua.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { estadoDoAgente, Loja, ESTADO_INICIAL } from './estado'

describe('estadoDoAgente', () => {
  it('traduz os estados que o LiveKit publica', () => {
    expect(estadoDoAgente('initializing')).toBe('iniciando')
    expect(estadoDoAgente('listening')).toBe('ouvindo')
    expect(estadoDoAgente('thinking')).toBe('pensando')
    expect(estadoDoAgente('speaking')).toBe('falando')
  })

  it('o que nao conhece vira desconhecido, em vez de quebrar', () => {
    // O SDK pode ganhar estados novos numa versao futura. Um estado novo nao
    // pode derrubar a tela.
    expect(estadoDoAgente('coisa_nova')).toBe('desconhecido')
    expect(estadoDoAgente(undefined)).toBe('desconhecido')
    expect(estadoDoAgente('')).toBe('desconhecido')
  })
})

describe('Loja', () => {
  it('avisa o ouvinte na inscricao e em cada mudanca', () => {
    const loja = new Loja()
    const ouvinte = vi.fn()
    loja.escuta(ouvinte)
    expect(ouvinte).toHaveBeenCalledOnce()

    loja.altera({ segundos: 5 })
    expect(ouvinte).toHaveBeenCalledTimes(2)
    expect(loja.atual.segundos).toBe(5)
  })

  it('para de avisar depois de cancelar', () => {
    const loja = new Loja()
    const ouvinte = vi.fn()
    const cancelar = loja.escuta(ouvinte)
    cancelar()
    loja.altera({ segundos: 1 })
    expect(ouvinte).toHaveBeenCalledOnce()
  })

  it('nao compartilha o objeto inicial entre instancias', () => {
    // ESTADO_INICIAL e modulo compartilhado. Se a loja mutasse ele, uma
    // sessao contaminaria a proxima.
    const loja = new Loja()
    loja.altera({ telefone: '5511987654321' })
    expect(ESTADO_INICIAL.telefone).toBe('')
  })
})

describe('primeira tela', () => {
  beforeEach(() => {
    sessionStorage.clear()
    history.replaceState(null, '', '/')
    document.body.innerHTML = '<div id="app"></div>'
    vi.resetModules()
  })

  it('quem chega sem telefone cai no formulario', async () => {
    await import('./main')
    const app = document.getElementById('app')!
    expect(app.querySelector('#telefone')).not.toBeNull()
    expect(app.querySelector('form')).not.toBeNull()
  })

  it('o codigo do link ja chega preenchido e o campo some', async () => {
    history.replaceState(null, '', '/?codigo=IARADEMO')
    await import('./main')
    const app = document.getElementById('app')!
    const campo = app.querySelector<HTMLInputElement>('#codigo')!
    expect(campo.value).toBe('IARADEMO')
    expect(campo.closest('label')!.hidden).toBe(true)
  })
})
