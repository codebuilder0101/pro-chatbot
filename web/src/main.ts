/**
 * Ponto de entrada e roteador das telas.
 *
 * A fase do estado decide qual tela esta no ar, exatamente como o `when
 * (state.phase)` do `MainActivity.kt`. Ter a mesma maquina de estados nos
 * dois clientes e o que permite tratar um relato do cliente uma vez so, em
 * vez de investigar duas vezes.
 *
 * O SDK do LiveKit entra por `import()` tardio, e isso nao e enfeite: ele
 * sozinho pesa quase meio megabyte, e a tela onde a pessoa digita o telefone
 * nao precisa dele. Quem abre o site num 4G de fabrica ve o formulario quase
 * na hora, e o SDK carrega em segundo plano enquanto ela digita.
 */

import './estilo.css'

import { VOZ_FIXA } from './config'
import { ESTADO_INICIAL, Loja, type Estado } from './estado'
import type { Sala } from './sala'
import {
  esquecerIdentidade,
  guardarIdentidade,
  identidadeInicial,
  type Identidade,
} from './sessao'
import { telaChamada } from './telas/chamada'
import { telaEntrada } from './telas/entrada'
import { telaFim } from './telas/fim'
import { telaInicio } from './telas/inicio'
import type { Tela } from './ui'

type NomeDaTela = 'entrada' | 'inicio' | 'chamada' | 'fim'

function telaDaFase(fase: Estado['fase']): NomeDaTela {
  switch (fase) {
    case 'entrada':
      return 'entrada'
    case 'inicio':
      return 'inicio'
    case 'conectando':
    case 'esperandoAvatar':
    case 'ativa':
    case 'reconectando':
      return 'chamada'
    case 'encerrada':
    case 'falhou':
      return 'fim'
  }
}

function iniciar(): void {
  const raiz = document.getElementById('app')
  if (!raiz) throw new Error('elemento #app nao encontrado')

  const identidade = identidadeInicial()

  // Quem recarregou a pagina no meio do uso nao precisa digitar de novo: a
  // guia ainda sabe quem e. Quem chega sem telefone ou sem codigo passa pela
  // tela de entrada.
  const jaIdentificada = Boolean(identidade.telefone && identidade.codigo)

  const loja = new Loja({
    ...ESTADO_INICIAL,
    telefone: identidade.telefone,
    nome: identidade.nome,
    codigo: identidade.codigo,
    fase: jaIdentificada ? 'inicio' : 'entrada',
    // Quem chegou pelo subdominio de voz ja comeca travado nele. O estado
    // inicial puro continua em `video`, para os testes nao dependerem do
    // hostname da maquina onde rodam.
    modo: VOZ_FIXA ? 'voz' : 'video',
  })

  // -- carregamento tardio do SDK ---------------------------------------

  let promessaDaSala: Promise<Sala> | null = null

  function obterSala(): Promise<Sala> {
    promessaDaSala ??= import('./sala').then((modulo) => new modulo.Sala(loja))
    return promessaDaSala
  }

  /**
   * Comeca a baixar o SDK sem bloquear nada.
   *
   * Chamado quando a pessoa chega na tela inicial. Entre ler a tela e tocar
   * no botao passa tempo de sobra para o download terminar, entao o clique
   * sai instantaneo sem que o primeiro carregamento tenha pagado por isso.
   */
  function adiantarSala(): void {
    void obterSala().catch(() => {
      // Falha aqui nao precisa aparecer: o clique tenta de novo e, se
      // falhar, mostra a mensagem no lugar certo.
      promessaDaSala = null
    })
  }

  async function comSala(acao: (sala: Sala) => void | Promise<void>): Promise<void> {
    try {
      const sala = await obterSala()
      await acao(sala)
    } catch (erro) {
      console.error('falha ao carregar o modulo da chamada', erro)
      promessaDaSala = null
      loja.altera({
        fase: 'falhou',
        erro: 'Nao consegui carregar a conversa. Confira a conexao e tente de novo.',
        carregando: false,
      })
    }
  }

  // -- telas -------------------------------------------------------------

  const telas: Partial<Record<NomeDaTela, Tela<Estado>>> = {}

  function montar(nome: NomeDaTela): Tela<Estado> {
    switch (nome) {
      case 'entrada':
        // Reconstruida a cada visita, de proposito: quem clicou em "Trocar
        // telefone" nao pode encontrar o numero antigo ainda no campo.
        return telaEntrada(
          { telefone: loja.atual.telefone, nome: loja.atual.nome, codigo: loja.atual.codigo },
          (nova: Identidade) => {
            guardarIdentidade(nova)
            loja.altera({
              telefone: nova.telefone,
              nome: nova.nome,
              codigo: nova.codigo,
              fase: 'inicio',
              erro: null,
            })
          },
        )

      case 'inicio':
        return telaInicio({
          aoComecar: (modo) => {
            // O modo entra no estado ANTES de iniciar: a Sala le dele para
            // montar o pedido da sessao e para saber se deve esperar faixa de
            // video ou de audio.
            loja.altera({ carregando: true, modo })
            void comSala(async (sala) => {
              await sala.iniciar()
              loja.altera({ carregando: false })
            })
          },
          aoTrocarTelefone: () => {
            esquecerIdentidade()
            loja.altera({ telefone: '', nome: '', fase: 'entrada', erro: null, micNegado: false })
          },
        })

      case 'chamada':
        return telaChamada({
          aoAlternarMudo: () => void comSala((sala) => sala.alternarMudo()),
          aoEncerrar: () => void comSala((sala) => sala.encerrar()),
          aoLiberarAudio: () => void comSala((sala) => sala.tentarLiberarAudio()),
        })

      case 'fim':
        return telaFim(() => void comSala((sala) => sala.reiniciar()))
    }
  }

  let noAr: NomeDaTela | null = null

  loja.escuta((estado) => {
    const nome = telaDaFase(estado.fase)

    if (nome !== noAr) {
      // A tela de entrada e sempre nova; as outras ficam em cache. A da
      // chamada em especial NAO pode ser recriada: ela guarda o <video> com
      // a faixa do avatar presa.
      if (nome === 'entrada' || !telas[nome]) telas[nome] = montar(nome)
      const tela = telas[nome]!
      raiz.replaceChildren(tela.el)
      noAr = nome
      if (nome === 'inicio') adiantarSala()
    }

    telas[nome]?.atualizar(estado)
  })
}

iniciar()
