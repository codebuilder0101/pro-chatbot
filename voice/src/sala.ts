/**
 * Dono do ciclo de vida da sala LiveKit no navegador, no produto so' de voz.
 *
 * **A diferenca de fundo para o avatar de video.** La', a chegada da faixa de
 * VIDEO era o sinal de que a IARA entrou na conversa, e era ela que a tela
 * desenhava. Aqui nao existe faixa de video nenhuma. Quem diz que a IARA
 * chegou e' a faixa de AUDIO dela, e e' nela que esta pendurado tudo o que
 * depende de "ela chegou": sair da tela de espera, e avisar o agente de que
 * pode falar.
 *
 * **Quem toca o som: nos, e tem de ser explicito.** Eu assumi o contrario na
 * primeira versao e o produto saiu mudo no primeiro teste real, em
 * 27/11/2026. O SDK do LiveKit **nao** toca faixa remota sozinho: assinar
 * entrega os dados, e so'. Enquanto a faixa nao estiver presa a um elemento
 * de midia que esteja no documento, nao sai som nenhum, e nada no console
 * acusa, porque do ponto de vista do SDK esta tudo certo.
 *
 * No avatar de video isso passou despercebido porque la' a faixa e' presa ao
 * `<video>` para mostrar o rosto, e o audio vem junto de carona. Aqui nao ha
 * `<video>`, entao o passo precisa existir por conta propria. Ver
 * `prenderAudio`.
 *
 * As tres diferencas que o navegador impoe, iguais as do avatar de video:
 *
 *   1. **Autoplay.** O navegador pode recusar tocar audio sem gesto do
 *      usuario. Num produto so' de voz isso nao e' um detalhe: a pessoa fica
 *      olhando uma tela parada em silencio e conclui que nada funciona.
 *      Tratado em `audioBloqueado` e no botao que chama `startAudio`.
 *   2. **Ordem do microfone.** O microfone e' pedido ANTES do token. Se
 *      pedissemos o token primeiro, uma recusa de permissao deixaria uma
 *      sessao paga reservada e uma sala vazia.
 *   3. **Sair da pagina.** Fechar a aba nao avisa ninguem. Sem desconectar
 *      no `pagehide`, o microfone fica aberto e os minutos correm.
 */

import {
  ConnectionState,
  Room,
  RoomEvent,
  Track,
  createLocalAudioTrack,
  type LocalAudioTrack,
  type Participant,
  type RemoteTrack,
} from 'livekit-client'

import { pedirSessao, ErroDeServidor, type Credenciais } from './api'
import { prenderAudio, soltarAudio, type AudioPreso, type FaixaTocavel } from './audioRemoto'
import { ESPERA_RECONEXAO } from './config'
import { estadoDoAgente, type Loja, type MotivoFim } from './estado'
import { esquecerCodigo } from './sessao'

const ATRIBUTO_ESTADO_AGENTE = 'lk.agent.state'

/**
 * O nome do atributo continua sendo `avatar_ready` mesmo sem avatar.
 *
 * Nao e' descuido. O agente e' o mesmo processo nos dois produtos e espera
 * por este nome exato antes da primeira fala. Renomear aqui por elegancia
 * faria o agente esperar o timeout inteiro e a saudacao sairia oito segundos
 * depois, sem erro nenhum para denunciar o motivo.
 */
const ATRIBUTO_PRONTO = 'app.avatar_ready'

/**
 * Segundos em "Chamando a IARA" antes de avisar que esta demorando.
 *
 * No avatar de video a pessoa via o circulo girando sobre o rosto e tinha
 * alguma paciencia. Aqui a tela fica muda e parada, entao o silencio precisa
 * ser explicado antes de virar desistencia.
 */
const SEGUNDOS_ATE_AVISAR_DEMORA = 15

export class Sala {
  private sala: Room | null = null
  private faixaMic: LocalAudioTrack | null = null
  private credenciais: Credenciais | null = null
  /** Identidade do participante que trouxe o audio da IARA. */
  private identidadeIara: string | null = null
  /** Faixa da IARA presa a um elemento que a toca. Ver `audioRemoto.ts`. */
  private audio: AudioPreso | null = null
  private tentativa = 0
  private encerradaPelaPessoa = false
  private cronometro: number | null = null
  private ticksEsperando = 0

  constructor(private readonly loja: Loja) {
    // `pagehide` e nao `beforeunload`: o Safari no iPhone nao dispara
    // `beforeunload` de forma confiavel quando a aba e' descartada, e e'
    // justamente nele que o microfone preso mais incomoda.
    addEventListener('pagehide', () => void this.desligar())
  }

  // -- entrada -------------------------------------------------------

  async iniciar(): Promise<void> {
    const fase = this.loja.atual.fase
    if (fase === 'conectando' || fase === 'ativa' || fase === 'esperandoIara') return

    this.encerradaPelaPessoa = false
    this.tentativa = 0
    this.loja.altera({
      fase: 'conectando',
      erro: null,
      aviso: null,
      micNegado: false,
      segundos: 0,
      agente: 'desconhecido',
      motivoFim: null,
    })

    // 1. Microfone primeiro. Uma recusa aqui nao custa nada; depois do token
    // ela custaria uma reserva de minutos e uma sala vazia.
    try {
      this.faixaMic = await createLocalAudioTrack({
        // Cancelamento de eco e' obrigatorio: sem ele o microfone capta a
        // propria voz da IARA saindo do alto-falante e a interrupcao dispara
        // sozinha, sem parar.
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      })
    } catch (erro) {
      this.tratarFalhaDeMicrofone(erro)
      return
    }

    // 2. Credencial de sala.
    const { telefone, nome, codigo } = this.loja.atual
    try {
      this.credenciais = await pedirSessao({ telefone, nome, codigo })
    } catch (erro) {
      this.soltarMicrofone()
      const mensagem =
        erro instanceof ErroDeServidor ? erro.message : 'Nao consegui falar com o servidor.'

      // 403 e' sempre recusa do codigo da empresa: o token server nao devolve
      // esse status por mais nada nenhum. E recusa de codigo nao pode cair na
      // tela de falha, porque la' o unico botao e' "Tentar de novo", que
      // reenvia exatamente o codigo que acabou de ser recusado. O cliente
      // ficou cinco dias nesse laco em dezembro de 2026. Entao: apagar o
      // codigo da guia e devolver a pessoa para a entrada, com o campo aberto
      // e o codigo recusado a' vista para ela comparar com o que recebeu.
      if (erro instanceof ErroDeServidor && erro.status === 403) {
        esquecerCodigo()
        this.loja.altera({ fase: 'entrada', erro: mensagem, codigoRecusado: true })
        return
      }

      this.loja.altera({ fase: 'falhou', erro: mensagem })
      return
    }

    // 3. Sala.
    try {
      await this.conectar(this.credenciais)
    } catch (erro) {
      console.error('falha ao entrar na sala', erro)
      this.soltarMicrofone()
      this.loja.altera({ fase: 'falhou', erro: 'Nao consegui entrar na conversa.' })
    }
  }

  private async conectar(credenciais: Credenciais): Promise<void> {
    // Sala nova a cada tentativa. Reaproveitar uma que acabou de cair
    // significa herdar faixas e ouvintes dela, e isso ja' custou um "Tentar
    // de novo" que falhava para sempre depois do primeiro timeout.
    await this.desmontarSala()

    const sala = new Room({
      // DESLIGADOS de proposito.
      //
      // adaptiveStream existe para poupar banda de VIDEO, ajustando a
      // qualidade ao tamanho do elemento na tela. Aqui nao ha video, entao
      // ele nao tem o que otimizar, e em compensacao amarra a assinatura da
      // faixa a' existencia de um elemento preso a ela. Esse elemento agora
      // existe, mas so' depois do `attach`, e nao vale correr o risco de uma
      // ordem de eventos deixar a conversa muda para economizar nada.
      //
      // dynacast e' sobre camadas de video publicadas. Tambem nao se aplica.
      adaptiveStream: false,
      dynacast: false,
    })

    this.sala = sala
    this.ouvirEventos(sala)

    await sala.connect(credenciais.livekitUrl, credenciais.token)

    if (this.faixaMic) {
      await sala.localParticipant.publishTrack(this.faixaMic)
      if (!this.loja.atual.micAtivo) await this.faixaMic.mute()
    }

    // O navegador pode ter recusado o audio. Estamos dentro do gesto de
    // clique que comecou tudo, entao esta e' a melhor chance de liberar.
    await this.tentarLiberarAudio()

    this.loja.altera({ fase: 'esperandoIara', aviso: null, erro: null })
    this.ligarCronometro()
  }

  // -- eventos da sala -----------------------------------------------

  private ouvirEventos(sala: Room): void {
    sala
      .on(RoomEvent.Connected, () => {
        this.tentativa = 0
        this.lerEstadoDeTodos(sala)
      })

      .on(RoomEvent.TrackSubscribed, (faixa: RemoteTrack, _pub, participante) => {
        // Audio e so' audio. Se algum dia um motor com video for despachado
        // para este endereco por engano, a faixa de video e' ignorada e a
        // conversa continua pelo som, em vez de a tela quebrar.
        if (faixa.kind !== Track.Kind.Audio) return
        if (this.identidadeIara) return

        // Antes de qualquer coisa: sem isto a conversa inteira acontece em
        // silencio e tudo o mais parece funcionar. Defensivo contra duas
        // presas ao mesmo tempo, que dariam eco da voz dela.
        this.audio = soltarAudio(this.audio)
        this.audio = prenderAudio(faixa as unknown as FaixaTocavel)

        this.identidadeIara = participante.identity
        this.loja.altera({ fase: 'ativa', aviso: null })
        void this.avisarQueEstaPronto()
        // A faixa so' existe agora, entao agora e' a hora de saber se o
        // navegador deixa toca-la. Perguntar antes dela chegar responde sempre
        // que sim, e o botao de desbloqueio nunca apareceria.
        void this.tentarLiberarAudio()
      })

      .on(RoomEvent.TrackUnsubscribed, (faixa: RemoteTrack, _pub, participante) => {
        if (faixa.kind !== Track.Kind.Audio) return
        if (participante.identity !== this.identidadeIara) return

        this.audio = soltarAudio(this.audio)
        this.identidadeIara = null
        this.loja.altera({
          // Durante uma reconexao a faixa cai e volta. Rebaixar a fase aqui
          // faria a tela dizer "Chamando a IARA" por cima do aviso de
          // reconexao, contradizendo o proprio aviso.
          fase: this.loja.atual.fase === 'ativa' ? 'esperandoIara' : this.loja.atual.fase,
          agente: 'desconhecido',
        })
      })

      .on(RoomEvent.ParticipantAttributesChanged, (_mudou, participante) => {
        this.lerEstadoDoAgente(participante)
      })

      .on(RoomEvent.ParticipantConnected, () => this.lerEstadoDeTodos(sala))

      .on(RoomEvent.ActiveSpeakersChanged, (falantes: Participant[]) => {
        // "Falando" sai daqui, e nao do atributo lk.agent.state.
        //
        // O agente marca "speaking" quando ENTREGA o audio, que ainda precisa
        // trafegar ate aqui. O rotulo acendia antes de o som sair. Este
        // evento vem da energia de audio que realmente chegou.
        //
        // Neste produto o rotulo carrega mais peso do que no video: ele e' a
        // unica confirmacao visual de que ela esta falando, porque nao ha
        // boca se mexendo na tela.
        const falando = falantes.some((p) => p.identity === this.identidadeIara)
        const atual = this.loja.atual
        if (falando) {
          this.loja.altera({ agente: 'falando' })
        } else if (atual.agente === 'falando') {
          this.loja.altera({ agente: 'ouvindo' })
        }
      })

      .on(RoomEvent.AudioPlaybackStatusChanged, () => {
        this.loja.altera({ audioBloqueado: !sala.canPlaybackAudio })
      })

      .on(RoomEvent.Reconnecting, () => {
        this.loja.altera({ fase: 'reconectando', aviso: 'Conexao instavel, reconectando' })
      })

      .on(RoomEvent.Reconnected, () => {
        this.tentativa = 0
        this.loja.altera({
          fase: this.identidadeIara ? 'ativa' : 'esperandoIara',
          aviso: null,
        })
      })

      .on(RoomEvent.Disconnected, () => void this.tratarQueda())

      .on(RoomEvent.MediaDevicesError, (erro: Error) => {
        console.error('erro de dispositivo de midia', erro)
      })
  }

  /**
   * Publica um atributo dizendo que o navegador ja' esta recebendo a IARA.
   *
   * O agente espera por este sinal antes da primeira fala. E' um handshake,
   * nao um atraso fixo: em rede boa a saudacao sai na hora, em rede ruim ela
   * espera o quanto for preciso em vez de falar para ninguem.
   *
   * Nao ha risco de travar os dois lados esperando um ao outro. O agente
   * publica a faixa de audio ao iniciar a sessao, antes de esperar por este
   * atributo, e desiste da espera em oito segundos de qualquer forma.
   */
  private async avisarQueEstaPronto(): Promise<void> {
    try {
      await this.sala?.localParticipant.setAttributes({ [ATRIBUTO_PRONTO]: '1' })
    } catch (erro) {
      console.warn('nao consegui avisar que a pagina esta pronta', erro)
    }
  }

  private lerEstadoDeTodos(sala: Room): void {
    for (const participante of sala.remoteParticipants.values()) {
      this.lerEstadoDoAgente(participante)
    }
  }

  private lerEstadoDoAgente(participante: Participant): void {
    const bruto = participante.attributes[ATRIBUTO_ESTADO_AGENTE]
    if (!bruto) return
    const lido = estadoDoAgente(bruto)

    // "Falando" e' ignorado aqui de proposito: ele chega antes de o audio
    // sair no alto-falante e faria o rotulo acender cedo demais. Quem manda
    // nesse estado e' o ActiveSpeakersChanged, que ouve o audio de verdade.
    //
    // "Pensando" vem daqui porque nao tem som nenhum para delatar.
    if (lido === 'desconhecido' || lido === 'falando') return

    // Nao rebaixa "Falando" enquanto o audio ainda estiver saindo.
    if (this.loja.atual.agente === 'falando' && lido === 'ouvindo') return

    this.loja.altera({ agente: lido })
  }

  // -- reconexao -----------------------------------------------------

  private async tratarQueda(): Promise<void> {
    if (this.encerradaPelaPessoa) {
      this.finalizar('usuario')
      return
    }

    const credenciais = this.credenciais
    if (!credenciais || this.tentativa >= ESPERA_RECONEXAO.length) {
      this.finalizar(this.tentativa > 0 ? 'rede' : 'servidor')
      return
    }

    // O SDK ja' tem reconexao interna. Este laco cobre o caso em que ela
    // desiste: espacamos as tentativas para nao martelar o servidor.
    const espera = ESPERA_RECONEXAO[this.tentativa] ?? 7_000
    this.tentativa += 1
    this.loja.altera({ fase: 'reconectando', aviso: 'Sem conexao, tentando de novo' })

    await new Promise((resolve) => setTimeout(resolve, espera))
    if (this.encerradaPelaPessoa) return

    try {
      await this.conectar(credenciais)
    } catch (erro) {
      console.warn(`tentativa ${this.tentativa} de reconexao falhou`, erro)
      void this.tratarQueda()
    }
  }

  // -- controles -----------------------------------------------------

  async alternarMudo(): Promise<void> {
    const proximo = !this.loja.atual.micAtivo
    this.loja.altera({ micAtivo: proximo })
    try {
      if (proximo) await this.faixaMic?.unmute()
      else await this.faixaMic?.mute()
    } catch (erro) {
      console.warn('nao consegui alterar o microfone', erro)
    }
  }

  /** Chamado pelo botao que aparece quando o navegador bloqueia o audio. */
  async tentarLiberarAudio(): Promise<void> {
    const sala = this.sala
    if (!sala) return
    try {
      await sala.startAudio()
    } catch {
      // Continua bloqueado. O botao fica na tela e a pessoa tenta de novo.
    }
    this.loja.altera({ audioBloqueado: !sala.canPlaybackAudio })
  }

  async encerrar(): Promise<void> {
    this.encerradaPelaPessoa = true
    await this.desligar()
    this.finalizar('usuario')
  }

  /** Volta para a tela inicial sem perder quem a pessoa e'. */
  async reiniciar(): Promise<void> {
    this.encerradaPelaPessoa = true
    this.tentativa = 0
    this.credenciais = null
    await this.desligar()
    this.loja.altera({
      fase: 'inicio',
      agente: 'desconhecido',
      motivoFim: null,
      erro: null,
      aviso: null,
      audioBloqueado: false,
      segundos: 0,
      micAtivo: true,
    })
  }

  // -- limpeza -------------------------------------------------------

  private async desligar(): Promise<void> {
    this.desligarCronometro()
    await this.desmontarSala()
    this.soltarMicrofone()
  }

  private async desmontarSala(): Promise<void> {
    // Zerado junto com a sala. Sem isto, a conversa seguinte comecaria
    // achando que a IARA ja' chegou, pularia a tela de espera e nunca
    // mandaria o sinal de prontidao: a saudacao sairia oito segundos tarde.
    this.audio = soltarAudio(this.audio)
    this.identidadeIara = null

    const sala = this.sala
    if (!sala) return
    this.sala = null
    sala.removeAllListeners()
    if (sala.state !== ConnectionState.Disconnected) {
      await sala.disconnect()
    }
  }

  /**
   * Para a faixa do microfone de verdade.
   *
   * Sem isto o indicador de microfone da aba fica aceso depois de a conversa
   * acabar, e a pessoa com razao pensa que continuamos ouvindo.
   */
  private soltarMicrofone(): void {
    this.faixaMic?.stop()
    this.faixaMic = null
  }

  private finalizar(motivo: MotivoFim): void {
    this.desligarCronometro()
    this.loja.altera({
      fase: 'encerrada',
      motivoFim: motivo,
      aviso: null,
      agente: 'desconhecido',
      audioBloqueado: false,
    })
  }

  private ligarCronometro(): void {
    if (this.cronometro !== null) return
    this.ticksEsperando = 0
    this.cronometro = setInterval(() => {
      this.loja.altera({ segundos: this.loja.atual.segundos + 1 })
      this.vigiarDemora()
    }, 1_000) as unknown as number
  }

  /**
   * Explica o silencio quando a IARA demora a chegar.
   *
   * Sem isto a tela fica dizendo "Chamando a IARA" indefinidamente, muda e
   * parada, e a pessoa fecha a aba achando que o produto nao funciona. O
   * aviso nao derruba nada e some sozinho quando o audio chega.
   */
  private vigiarDemora(): void {
    if (this.loja.atual.fase !== 'esperandoIara') {
      this.ticksEsperando = 0
      return
    }
    this.ticksEsperando += 1
    if (this.ticksEsperando === SEGUNDOS_ATE_AVISAR_DEMORA) {
      this.loja.altera({ aviso: 'Esta demorando mais que o normal' })
    }
  }

  private desligarCronometro(): void {
    this.ticksEsperando = 0
    if (this.cronometro === null) return
    clearInterval(this.cronometro)
    this.cronometro = null
  }

  // -- erros ---------------------------------------------------------

  /**
   * Traduz a recusa do microfone em algo acionavel.
   *
   * Importa separar os casos: quem negou a permissao precisa mexer no
   * cadeado da barra de endereco, quem nao tem microfone precisa de outro
   * aparelho, e quem esta num site sem HTTPS nunca vai conseguir, porque o
   * navegador nao entrega microfone fora de contexto seguro.
   */
  private tratarFalhaDeMicrofone(erro: unknown): void {
    const nome = erro instanceof Error ? erro.name : ''
    let mensagem: string

    if (!isSecureContext) {
      mensagem =
        'O navegador so libera o microfone em paginas seguras. Abra o endereco com https.'
    } else if (nome === 'NotAllowedError' || nome === 'SecurityError') {
      mensagem =
        'Sem acesso ao microfone a IARA nao consegue te ouvir. Toque no cadeado ao lado do endereco e permita o microfone.'
    } else if (nome === 'NotFoundError' || nome === 'OverconstrainedError') {
      mensagem = 'Nao encontrei um microfone neste aparelho.'
    } else if (nome === 'NotReadableError') {
      mensagem =
        'O microfone esta sendo usado por outro programa. Feche a outra chamada e tente de novo.'
    } else {
      console.error('falha ao abrir o microfone', erro)
      mensagem = 'Nao consegui abrir o microfone.'
    }

    this.loja.altera({ fase: 'inicio', erro: mensagem, micNegado: true })
  }
}
