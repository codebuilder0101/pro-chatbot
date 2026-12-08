/**
 * Testes das telas.
 *
 * Duas coisas aqui valem mais do que as outras.
 *
 * **Nenhum <video> da tela da chamada pode receber faixa remota.** E' o que
 * separa este produto do avatar de video. Um elemento de video capaz de
 * receber faixa assinaria video se algum dia um motor caro fosse despachado
 * para este endereco por engano, e o produto barato passaria a pagar o preco
 * do caro sem ninguem notar.
 *
 * Desde 02/12/2026 existe um <video> aqui: a abertura de particulas que o
 * cliente pediu. Ele e' decorativo, toca um arquivo nosso e nunca encosta no
 * SDK. Por isso o teste deixou de ser "nao existe video" e passou a ser "todo
 * video aponta para arquivo local", que e' a invariante que de fato protege.
 * A outra metade da protecao esta em `sala.ts`, que descarta faixa que nao
 * seja de audio.
 *
 * **O circulo de espera obedece a FASE.** Nao existe faixa de video de onde
 * deduzir "ela chegou", e a tela e' reaproveitada entre conversas. Amarrar o
 * circulo a qualquer outra coisa deixa a pessoa olhando uma tela muda e
 * parada sem saber se deve esperar ou desistir.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ESTADO_INICIAL, type Estado } from '../estado'
import { telaChamada } from './chamada'
import { telaEntrada } from './entrada'
import { telaFim } from './fim'
import { telaInicio } from './inicio'

function comEstado(parte: Partial<Estado>): Estado {
  return { ...ESTADO_INICIAL, ...parte }
}

const acoesDaChamada = {
  aoAlternarMudo: vi.fn(),
  aoEncerrar: vi.fn(),
  aoLiberarAudio: vi.fn(),
}

// jsdom nao implementa `play()`: sem isto cada teste que entra em
// `conectando` cospe "Not implemented" no console e esconde erro de verdade.
beforeEach(() => {
  vi.clearAllMocks()
  HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve())
  HTMLMediaElement.prototype.pause = vi.fn()
})

describe('tela da chamada', () => {
  it('nenhum video da tela pode receber faixa remota', () => {
    const tela = telaChamada(acoesDaChamada)
    const videos = [...tela.el.querySelectorAll('video')]

    // A abertura e' um video, entao existe um. O que nao pode existir e' um
    // video vazio esperando faixa: todo um deles tem de ja' estar tocando um
    // arquivo nosso, mudo e fora do alcance da pessoa.
    for (const video of videos) {
      expect(video.getAttribute('src')?.startsWith('/')).toBe(true)
      expect(video.srcObject).toBeFalsy()
      expect(video.muted).toBe(true)
      expect(video.getAttribute('aria-hidden')).toBe('true')
    }
  })

  it('mostra o circulo ate a conversa ficar ativa', () => {
    const tela = telaChamada(acoesDaChamada)
    const girando = () => tela.el.querySelector<HTMLElement>('.girando')!

    tela.atualizar(comEstado({ fase: 'conectando' }))
    expect(girando().hidden).toBe(false)

    tela.atualizar(comEstado({ fase: 'esperandoIara' }))
    expect(girando().hidden).toBe(false)

    tela.atualizar(comEstado({ fase: 'ativa' }))
    expect(girando().hidden).toBe(true)
  })

  it('traz o circulo de volta quando a faixa cai e na reconexao', () => {
    // A tela e' a mesma instancia entre conversas e dentro de uma mesma
    // conversa. Ver o cabecalho deste arquivo.
    const tela = telaChamada(acoesDaChamada)
    const girando = () => tela.el.querySelector<HTMLElement>('.girando')!

    tela.atualizar(comEstado({ fase: 'ativa' }))
    expect(girando().hidden).toBe(true)

    tela.atualizar(comEstado({ fase: 'esperandoIara' }))
    expect(girando().hidden).toBe(false)

    tela.atualizar(comEstado({ fase: 'ativa' }))
    tela.atualizar(comEstado({ fase: 'reconectando' }))
    expect(girando().hidden).toBe(false)
  })

  it('o retrato fica sempre, porque e o que este produto mostra', () => {
    const tela = telaChamada(acoesDaChamada)
    const retrato = tela.el.querySelector<HTMLImageElement>('.palco img')!

    tela.atualizar(comEstado({ fase: 'esperandoIara' }))
    expect(retrato.hidden).toBe(false)

    tela.atualizar(comEstado({ fase: 'ativa', agente: 'falando' }))
    expect(retrato.hidden).toBe(false)
  })

  it('o rotulo diz o que esta acontecendo, que aqui e a unica pista visual', () => {
    const tela = telaChamada(acoesDaChamada)
    const rotulo = () => tela.el.querySelector<HTMLElement>('.estado')!.textContent

    tela.atualizar(comEstado({ fase: 'conectando' }))
    expect(rotulo()).toBe('Conectando')

    tela.atualizar(comEstado({ fase: 'esperandoIara' }))
    expect(rotulo()).toBe('Chamando a IARA')

    tela.atualizar(comEstado({ fase: 'ativa', agente: 'pensando' }))
    expect(rotulo()).toBe('Pensando')

    tela.atualizar(comEstado({ fase: 'ativa', agente: 'falando' }))
    expect(rotulo()).toBe('Falando')

    tela.atualizar(comEstado({ fase: 'ativa', agente: 'ouvindo' }))
    expect(rotulo()).toBe('Ouvindo')

    tela.atualizar(comEstado({ fase: 'reconectando' }))
    expect(rotulo()).toBe('Reconectando')
  })

  it('o halo so pulsa enquanto ela fala', () => {
    const tela = telaChamada(acoesDaChamada)
    const palco = () => tela.el.querySelector<HTMLElement>('.palco')!

    tela.atualizar(comEstado({ fase: 'ativa', agente: 'falando' }))
    expect(palco().classList.contains('palco--falando')).toBe(true)

    tela.atualizar(comEstado({ fase: 'ativa', agente: 'ouvindo' }))
    expect(palco().classList.contains('palco--falando')).toBe(false)
  })

  it('oferece o botao de liberar audio quando o navegador bloqueia', () => {
    // Num produto so' de voz o autoplay bloqueado e' falha total: a pessoa
    // ve uma tela parada em silencio e conclui que nada funciona.
    const tela = telaChamada(acoesDaChamada)
    const botao = () => tela.el.querySelector<HTMLButtonElement>('.aviso-audio')!

    tela.atualizar(comEstado({ fase: 'ativa' }))
    expect(botao().hidden).toBe(true)

    tela.atualizar(comEstado({ fase: 'ativa', audioBloqueado: true }))
    expect(botao().hidden).toBe(false)

    botao().click()
    expect(acoesDaChamada.aoLiberarAudio).toHaveBeenCalledOnce()
  })

  it('mostra o aviso de demora sem derrubar a conversa', () => {
    const tela = telaChamada(acoesDaChamada)
    const pilula = () => tela.el.querySelector<HTMLElement>('.pilula')!

    tela.atualizar(comEstado({ fase: 'esperandoIara' }))
    expect(pilula().hidden).toBe(true)

    tela.atualizar(
      comEstado({ fase: 'esperandoIara', aviso: 'Esta demorando mais que o normal' }),
    )
    expect(pilula().hidden).toBe(false)
    expect(pilula().textContent).toBe('Esta demorando mais que o normal')
  })

  it('o botao de microfone troca de icone e de rotulo', () => {
    const tela = telaChamada(acoesDaChamada)
    const mic = () => tela.el.querySelector<HTMLButtonElement>('.botao-redondo')!

    tela.atualizar(comEstado({ fase: 'ativa', micAtivo: true }))
    expect(mic().getAttribute('aria-label')).toBe('Mudo')
    expect(mic().classList.contains('botao-redondo--mudo')).toBe(false)

    tela.atualizar(comEstado({ fase: 'ativa', micAtivo: false }))
    expect(mic().getAttribute('aria-label')).toBe('Ativar microfone')
    expect(mic().classList.contains('botao-redondo--mudo')).toBe(true)
  })

  it('conta o tempo no topo', () => {
    const tela = telaChamada(acoesDaChamada)
    tela.atualizar(comEstado({ fase: 'ativa', segundos: 75 }))
    expect(tela.el.querySelector('.topo-tempo')!.textContent).toBe('01:15')
  })
})

describe('tela inicial', () => {
  it('tem um botao so, e nao fala em video', () => {
    const tela = telaInicio({ aoComecar: vi.fn(), aoTrocarTelefone: vi.fn() })

    const rotulos = [...tela.el.querySelectorAll('button')]
      .filter((b) => !b.hidden)
      .map((b) => b.textContent)

    expect(rotulos).toEqual(['Conversar com a IARA', 'Trocar telefone'])
    expect(tela.el.textContent).not.toMatch(/v[ií]deo/i)
  })

  it('trava o botao enquanto o pedido esta no ar', () => {
    // Sem isto, quem clica e nao ve resposta na hora clica de novo, e o
    // servidor abre duas sessoes reservando minutos cada.
    const aoComecar = vi.fn()
    const tela = telaInicio({ aoComecar, aoTrocarTelefone: vi.fn() })
    const botao = tela.el.querySelector<HTMLButtonElement>('.botao')!

    tela.atualizar(comEstado({ fase: 'inicio', carregando: true }))
    expect(botao.disabled).toBe(true)

    tela.atualizar(comEstado({ fase: 'inicio', carregando: false }))
    expect(botao.disabled).toBe(false)
    botao.click()
    expect(aoComecar).toHaveBeenCalledOnce()
  })

  it('mostra a recusa do microfone, que e onde a pessoa resolve', () => {
    const tela = telaInicio({ aoComecar: vi.fn(), aoTrocarTelefone: vi.fn() })
    const erro = () => tela.el.querySelector<HTMLElement>('.erro')!

    tela.atualizar(comEstado({ fase: 'inicio' }))
    expect(erro().hidden).toBe(true)

    tela.atualizar(comEstado({ fase: 'inicio', erro: 'Toque no cadeado', micNegado: true }))
    expect(erro().hidden).toBe(false)
    expect(erro().textContent).toBe('Toque no cadeado')
  })

  it('identifica quem esta conectada sem expor o telefone inteiro', () => {
    const tela = telaInicio({ aoComecar: vi.fn(), aoTrocarTelefone: vi.fn() })
    const nota = () => [...tela.el.querySelectorAll('.rodape-nota')].map((n) => n.textContent)

    tela.atualizar(comEstado({ fase: 'inicio', telefone: '66996732359' }))
    expect(nota()).toContain('Telefone terminando em 2359')

    tela.atualizar(comEstado({ fase: 'inicio', telefone: '66996732359', nome: 'Ana' }))
    expect(nota()).toContain('Conectada como Ana')
  })
})

describe('tela de entrada', () => {
  function montar(
    inicial = { telefone: '', nome: '', codigo: '' },
    opcoes: { codigoRecusado?: boolean; erro?: string | null } = {},
  ) {
    const aoEntrar = vi.fn()
    const tela = telaEntrada(inicial, aoEntrar, opcoes)
    const campo = (id: string) => tela.el.querySelector<HTMLInputElement>(`#${id}`)!
    const enviar = () =>
      tela.el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
    return { tela, aoEntrar, campo, enviar }
  }

  it('recusa telefone curto demais', () => {
    const { aoEntrar, campo, enviar, tela } = montar()
    campo('telefone').value = '6699'
    campo('codigo').value = 'ABCD2345'
    enviar()

    expect(aoEntrar).not.toHaveBeenCalled()
    expect(tela.el.querySelector('.erro')!.textContent).toMatch(/telefone com DDD/)
  })

  it('exige o codigo quando ele nao veio no link', () => {
    const { aoEntrar, campo, enviar, tela } = montar()
    campo('telefone').value = '(66) 99673-2359'
    enviar()

    expect(aoEntrar).not.toHaveBeenCalled()
    expect(tela.el.querySelector('.erro')!.textContent).toMatch(/codigo da sua empresa/)
  })

  it('esconde o campo do codigo para quem chegou pelo link da empresa', () => {
    const { tela } = montar({ telefone: '', nome: '', codigo: 'ABCD2345' })
    const campoCodigo = tela.el.querySelector<HTMLElement>('label[for="codigo"]')!
    expect(campoCodigo.hidden).toBe(true)
  })

  it('entrega so os digitos do telefone', () => {
    // O servidor normaliza de novo, mas mandar formatado faria o telefone
    // chegar diferente no n8n dependendo de quem digitou.
    const { aoEntrar, campo, enviar } = montar()
    campo('telefone').value = '(66) 99673-2359'
    campo('nome').value = '  Ana  '
    campo('codigo').value = 'ABCD2345'
    enviar()

    expect(aoEntrar).toHaveBeenCalledWith({
      telefone: '66996732359',
      nome: 'Ana',
      codigo: 'ABCD2345',
    })
  })

  it('formata o telefone enquanto a pessoa digita', () => {
    const { campo } = montar()
    const telefone = campo('telefone')
    telefone.value = '66996732359'
    telefone.dispatchEvent(new Event('input'))
    expect(telefone.value).toBe('(66) 99673-2359')
  })
})

/**
 * O laco de dezembro de 2026, que custou cinco dias de acesso do cliente.
 *
 * Ele digitou o codigo errado uma vez no celular. O codigo foi guardado na
 * guia antes de o servidor ver se prestava, e a partir dai a tela de entrada
 * escondeu o campo, porque codigo guardado quer dizer "veio no link da
 * empresa". A tela de falha so' tem "Tentar de novo", que reenviava o mesmo
 * codigo. Oito tentativas em cinco dias, todas identicas no log.
 *
 * O que estes casos protegem nao e' uma mensagem: e' existir saida.
 */
describe('tela de entrada depois de o servidor recusar o codigo', () => {
  function montarRecusada(codigo = 'M2G7X7DI') {
    const aoEntrar = vi.fn()
    const tela = telaEntrada({ telefone: '66996732359', nome: 'Leandro', codigo }, aoEntrar, {
      codigoRecusado: true,
      erro: 'Codigo de acesso invalido ou sem saldo. Referencia 3BTJYA.',
    })
    const campo = (id: string) => tela.el.querySelector<HTMLInputElement>(`#${id}`)!
    const enviar = () =>
      tela.el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
    return { tela, aoEntrar, campo, enviar }
  }

  it('traz o campo do codigo de volta, mesmo havendo codigo guardado', () => {
    // Esta e' a asercao que fecha o laco. Com o campo escondido nao existe
    // nenhum caminho na interface para trocar o codigo: "Trocar telefone"
    // preserva o codigo de proposito.
    const { tela } = montarRecusada()
    expect(tela.el.querySelector<HTMLElement>('label[for="codigo"]')!.hidden).toBe(false)
  })

  it('mostra o codigo recusado, que e como a pessoa acha a letra errada', () => {
    const { campo } = montarRecusada('M2G7X7DI')
    expect(campo('codigo').value).toBe('M2G7X7DI')
  })

  it('repete a recusa do servidor, com a referencia do log', () => {
    const { tela } = montarRecusada()
    const erro = tela.el.querySelector<HTMLElement>('.erro')!
    expect(erro.hidden).toBe(false)
    expect(erro.textContent).toMatch(/3BTJYA/)
  })

  it('nao perde o telefone que ja estava certo', () => {
    // A recusa e' do codigo. Fazer a pessoa redigitar o telefone no celular
    // seria cobrar dela por um erro que nao foi dela.
    const { campo } = montarRecusada()
    expect(campo('telefone').value).toBe('(66) 99673-2359')
    expect(campo('nome').value).toBe('Leandro')
  })

  it('apaga a recusa assim que a pessoa mexe no codigo', () => {
    const { tela, campo } = montarRecusada()
    campo('codigo').value = 'M2G7X7DY'
    campo('codigo').dispatchEvent(new Event('input'))
    expect(tela.el.querySelector<HTMLElement>('.erro')!.hidden).toBe(true)
  })

  it('envia o codigo corrigido, e nao o que estava guardado', () => {
    const { aoEntrar, campo, enviar } = montarRecusada('M2G7X7DI')
    campo('codigo').value = 'M2G7X7DY'
    enviar()

    expect(aoEntrar).toHaveBeenCalledWith({
      telefone: '66996732359',
      nome: 'Leandro',
      codigo: 'M2G7X7DY',
    })
  })

  it('reabre o campo se a pessoa apagar o codigo e tentar enviar vazio', () => {
    const { tela, aoEntrar, campo, enviar } = montarRecusada()
    campo('codigo').value = ''
    enviar()

    expect(aoEntrar).not.toHaveBeenCalled()
    expect(tela.el.querySelector<HTMLElement>('label[for="codigo"]')!.hidden).toBe(false)
  })
})

describe('tela de fim', () => {
  it('separa fim normal de falha', () => {
    const aoRecomecar = vi.fn()
    const tela = telaFim(aoRecomecar)
    const titulo = () => tela.el.querySelector('h1')!.textContent
    const botao = () => tela.el.querySelector<HTMLButtonElement>('.botao')!

    tela.atualizar(comEstado({ fase: 'encerrada', motivoFim: 'usuario' }))
    expect(titulo()).toBe('Conversa encerrada')
    expect(botao().textContent).toBe('Conversar de novo')

    tela.atualizar(comEstado({ fase: 'falhou', erro: 'Codigo invalido' }))
    expect(titulo()).toBe('Nao consegui conectar')
    expect(botao().textContent).toBe('Tentar de novo')
    expect(tela.el.querySelector('.dica')!.textContent).toBe('Codigo invalido')

    botao().click()
    expect(aoRecomecar).toHaveBeenCalledOnce()
  })

  it('explica o fim por tempo e o fim por rede de formas diferentes', () => {
    const tela = telaFim(vi.fn())
    const detalhe = () => tela.el.querySelector('.dica')!.textContent

    tela.atualizar(comEstado({ fase: 'encerrada', motivoFim: 'servidor' }))
    expect(detalhe()).toBe('A sessao chegou ao tempo maximo.')

    tela.atualizar(comEstado({ fase: 'encerrada', motivoFim: 'rede' }))
    expect(detalhe()).toBe('Perdemos a conexao e nao consegui voltar.')
  })
})
