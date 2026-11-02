/**
 * Testes das telas.
 *
 * Verificam o que o build e o type check nao conseguem ver: que a tela
 * realmente monta, que a validacao recusa o que precisa recusar, e que o
 * rotulo de estado diz o que esta acontecendo.
 *
 * O caso do rotulo nao e detalhe de enfeite. "Falando" vinha do atributo
 * `lk.agent.state`, que o agente marca quando ENTREGA o audio ao motor de
 * avatar, antes de a boca se mexer. A regra correta esta fixada aqui.
 */

import { describe, expect, it, vi } from 'vitest'

import { ESTADO_INICIAL, type Estado } from '../estado'
import { telaChamada } from './chamada'
import { telaEntrada } from './entrada'
import { telaFim } from './fim'
import { telaInicio } from './inicio'

function comEstado(parte: Partial<Estado>): Estado {
  return { ...ESTADO_INICIAL, ...parte }
}

describe('tela de entrada', () => {
  const vazia = { telefone: '', nome: '', codigo: '' }

  it('mostra o campo do codigo quando ele nao veio no link', () => {
    const tela = telaEntrada(vazia, vi.fn())
    const campo = tela.el.querySelector<HTMLInputElement>('#codigo')
    expect(campo).not.toBeNull()
    expect(campo!.closest('label')!.hidden).toBe(false)
  })

  it('esconde o campo do codigo quando ele veio no link', () => {
    // E o caso que o cliente pediu: a pessoa digita somente o telefone.
    const tela = telaEntrada({ ...vazia, codigo: 'IARADEMO' }, vi.fn())
    const campo = tela.el.querySelector<HTMLInputElement>('#codigo')!
    expect(campo.closest('label')!.hidden).toBe(true)
  })

  it('formata o telefone enquanto digita', () => {
    const tela = telaEntrada(vazia, vi.fn())
    const campo = tela.el.querySelector<HTMLInputElement>('#telefone')!
    campo.value = '11987654321'
    campo.dispatchEvent(new Event('input'))
    expect(campo.value).toBe('(11) 98765-4321')
  })

  it('recusa telefone sem DDD e nao chama o servidor', () => {
    const aoEntrar = vi.fn()
    const tela = telaEntrada({ ...vazia, codigo: 'IARADEMO' }, aoEntrar)
    const campo = tela.el.querySelector<HTMLInputElement>('#telefone')!
    campo.value = '98765-4321'
    tela.el.querySelector('form')!.dispatchEvent(new Event('submit'))

    expect(aoEntrar).not.toHaveBeenCalled()
    const erro = tela.el.querySelector<HTMLElement>('.erro')!
    expect(erro.hidden).toBe(false)
    expect(erro.textContent).toContain('DDD')
  })

  it('recusa entrar sem codigo quando ele e necessario', () => {
    const aoEntrar = vi.fn()
    const tela = telaEntrada(vazia, aoEntrar)
    tela.el.querySelector<HTMLInputElement>('#telefone')!.value = '(11) 98765-4321'
    tela.el.querySelector('form')!.dispatchEvent(new Event('submit'))
    expect(aoEntrar).not.toHaveBeenCalled()
    expect(tela.el.querySelector<HTMLElement>('.erro')!.textContent).toContain('codigo')
  })

  it('entrega o telefone so com digitos', () => {
    // O que sai daqui vai direto para o n8n, que filtra por igualdade exata.
    const aoEntrar = vi.fn()
    const tela = telaEntrada({ ...vazia, codigo: 'IARADEMO' }, aoEntrar)
    tela.el.querySelector<HTMLInputElement>('#telefone')!.value = '+55 (11) 98765-4321'
    tela.el.querySelector<HTMLInputElement>('#nome')!.value = '  Ana  '
    tela.el.querySelector('form')!.dispatchEvent(new Event('submit'))

    expect(aoEntrar).toHaveBeenCalledWith({
      telefone: '5511987654321',
      nome: 'Ana',
      codigo: 'IARADEMO',
    })
  })
})

describe('tela inicial', () => {
  it('chama o inicio da conversa no clique', () => {
    const aoComecar = vi.fn()
    const tela = telaInicio({ aoComecar, aoTrocarTelefone: vi.fn() })
    tela.atualizar(comEstado({ fase: 'inicio' }))
    tela.el.querySelector<HTMLButtonElement>('.botao')!.click()
    expect(aoComecar).toHaveBeenCalledOnce()
  })

  it('mostra a recusa do microfone, que e resolvida nesta tela', () => {
    const tela = telaInicio({ aoComecar: vi.fn(), aoTrocarTelefone: vi.fn() })
    tela.atualizar(comEstado({ erro: 'Toque no cadeado e permita o microfone.', micNegado: true }))
    const erro = tela.el.querySelector<HTMLElement>('.erro')!
    expect(erro.hidden).toBe(false)
    expect(erro.textContent).toContain('cadeado')
  })

  it('identifica quem esta conectada sem mostrar o telefone inteiro', () => {
    const tela = telaInicio({ aoComecar: vi.fn(), aoTrocarTelefone: vi.fn() })
    tela.atualizar(comEstado({ telefone: '5511987654321' }))
    const textos = [...tela.el.querySelectorAll('.rodape-nota')].map((n) => n.textContent ?? '')
    expect(textos.some((t) => t.includes('4321'))).toBe(true)
    expect(textos.some((t) => t.includes('5511987654321'))).toBe(false)
  })
})

describe('tela da chamada', () => {
  const acoes = {
    aoAlternarMudo: vi.fn(),
    aoEncerrar: vi.fn(),
    aoLiberarAudio: vi.fn(),
  }

  it('mostra o cronometro', () => {
    const tela = telaChamada(acoes)
    tela.atualizar(comEstado({ fase: 'ativa', segundos: 75 }))
    expect(tela.el.querySelector('.topo-tempo')!.textContent).toBe('01:15')
  })

  it('diz Chamando a IARA enquanto o avatar nao publica video', () => {
    const tela = telaChamada(acoes)
    tela.atualizar(comEstado({ fase: 'esperandoAvatar' }))
    expect(tela.el.querySelector('.estado')!.textContent).toBe('Chamando a IARA')
  })

  it('o aviso de reconexao vence o rotulo de estado do agente', () => {
    // Durante a reconexao a faixa cai e volta. Dizer "Chamando a IARA" por
    // cima do aviso de reconexao contradiz o proprio aviso.
    const tela = telaChamada(acoes)
    tela.atualizar(comEstado({ fase: 'reconectando', agente: 'falando', aviso: 'Sem conexao' }))
    expect(tela.el.querySelector('.estado')!.textContent).toBe('Reconectando')
    expect(tela.el.querySelector<HTMLElement>('.pilula')!.hidden).toBe(false)
  })

  it('acende o halo apenas quando o audio esta realmente saindo', () => {
    const tela = telaChamada(acoes)
    tela.atualizar(comEstado({ fase: 'ativa', agente: 'pensando' }))
    expect(tela.el.querySelector('.palco')!.classList.contains('palco--falando')).toBe(false)
    tela.atualizar(comEstado({ fase: 'ativa', agente: 'falando' }))
    expect(tela.el.querySelector('.palco')!.classList.contains('palco--falando')).toBe(true)
  })

  it('prende e solta a faixa de video sem recriar o elemento', () => {
    // Recriar o <video> derruba a faixa do avatar no meio da conversa.
    const tela = telaChamada(acoes)
    const video = tela.el.querySelector('video')!
    const attach = vi.fn()
    const detach = vi.fn()
    const faixa = { attach, detach } as unknown as Estado['faixaAvatar']

    tela.atualizar(comEstado({ fase: 'ativa', faixaAvatar: faixa }))
    expect(attach).toHaveBeenCalledWith(video)
    expect(video.hidden).toBe(false)

    // Mesma faixa de novo: nao prende duas vezes.
    tela.atualizar(comEstado({ fase: 'ativa', faixaAvatar: faixa }))
    expect(attach).toHaveBeenCalledOnce()

    tela.atualizar(comEstado({ fase: 'esperandoAvatar', faixaAvatar: null }))
    expect(detach).toHaveBeenCalledWith(video)
    expect(video.hidden).toBe(true)
    expect(tela.el.querySelector('video')).toBe(video)
  })

  it('oferece o botao de liberar audio quando o navegador bloqueia', () => {
    // Sem isto a IARA fala e ninguem ouve, sem erro nenhum na tela.
    const tela = telaChamada(acoes)
    tela.atualizar(comEstado({ fase: 'ativa', audioBloqueado: false }))
    expect(tela.el.querySelector<HTMLElement>('.aviso-audio')!.hidden).toBe(true)
    tela.atualizar(comEstado({ fase: 'ativa', audioBloqueado: true }))
    expect(tela.el.querySelector<HTMLElement>('.aviso-audio')!.hidden).toBe(false)
  })
})

describe('tela de fim', () => {
  it('separa fim normal de falha', () => {
    const tela = telaFim(vi.fn())
    tela.atualizar(comEstado({ fase: 'encerrada', motivoFim: 'usuario' }))
    expect(tela.el.querySelector('h1')!.textContent).toBe('Conversa encerrada')
    expect(tela.el.querySelector('.dica')!.textContent).toBe('Ate a proxima.')

    tela.atualizar(comEstado({ fase: 'falhou', erro: 'Nao consegui entrar na conversa.' }))
    expect(tela.el.querySelector('h1')!.textContent).toBe('Nao consegui conectar')
    expect(tela.el.querySelector('.botao')!.textContent).toBe('Tentar de novo')
  })

  it('explica a perda de rede', () => {
    const tela = telaFim(vi.fn())
    tela.atualizar(comEstado({ fase: 'encerrada', motivoFim: 'rede' }))
    expect(tela.el.querySelector('.dica')!.textContent).toContain('Perdemos a conexao')
  })
})
