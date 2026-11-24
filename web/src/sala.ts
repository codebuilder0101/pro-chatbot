/**
 * Dono do ciclo de vida da sala LiveKit no navegador.
 *
 * Espelho de `RoomManager.kt` do app, com as diferencas que o navegador
 * impoe e que nao existem no Android:
 *
 *   1. **Autoplay.** O navegador pode recusar tocar audio sem gesto do
 *      usuario. Quando isso acontece a IARA fala e ninguem ouve, sem erro
 *      nenhum. Tratado em `audioBloqueado` e no botao que chama `startAudio`.
 *   2. **Ordem do microfone.** Aqui o microfone e pedido ANTES do token. No
 *      app a permissao e checada na tela inicial; na web, se pedissemos o
 *      token primeiro, uma recusa de permissao deixaria uma sessao paga
 *      reservada e uma sala vazia.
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
  type RemoteVideoTrack,
} from 'livekit-client'

import { pedirSessao, ErroDeServidor, type Credenciais } from './api'
import { ESPERA_RECONEXAO } from './config'
import { estadoDoAgente, type Loja, type MotivoFim } from './estado'

const ATRIBUTO_ESTADO_AGENTE = 'lk.agent.state'
const ATRIBUTO_PRONTO = 'app.avatar_ready'

export class Sala {
  private sala: Room | null = null
  private faixaMic: LocalAudioTrack | null = null
  private credenciais: Credenciais | null = null
  private identidadeAvatar: string | null = null
  private tentativa = 0
  private encerradaPelaPessoa = false
  private cronometro: number | null = null

  constructor(private readonly loja: Loja) {
    // `pagehide` e nao `beforeunload`: o Safari no iPhone nao dispara
    // `beforeunload` de forma confiavel quando a aba e descartada, e e
    // justamente nele que o microfone preso mais incomoda.
    addEventListener('pagehide', () => void this.desligar())
  }

  // -- entrada -------------------------------------------------------

  async iniciar(): Promise<void> {
    const fase = this.loja.atual.fase
    if (fase === 'conectando' || fase === 'ativa' || fase === 'esperandoAvatar') return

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
        // Cancelamento de eco e obrigatorio: sem ele o microfone capta a
        // propria voz da IARA saindo do alto-falante e o barge-in dispara
        // sozinho, sem parar.
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      })
    } catch (erro) {
      this.tratarFalhaDeMicrofone(erro)
      return
    }

    // 2. Credencial de sala.
    const { telefone, nome, codigo, modo } = this.loja.atual
    try {
      this.credenciais = await pedirSessao({ telefone, nome, codigo, modo })
    } catch (erro) {
      this.soltarMicrofone()
      const mensagem =
        erro instanceof ErroDeServidor ? erro.message : 'Nao consegui falar com o servidor.'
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
    // significa herdar faixas e ouvintes dela, e no app isso ja custou um
    // "Tentar de novo" que falhava para sempre depois do primeiro timeout.
    await this.desmontarSala()

    const sala = new Room({
      // DESLIGADOS de proposito, e isto e importante.
      //
      // adaptiveStream so assina o video quando ha um elemento preso a
      // faixa, e dynacast ajusta camadas conforme quem assina. Numa chamada
      // com uma unica faixa e um unico assinante nenhum dos dois economiza
      // nada, e os dois criam rampa de qualidade no comeco: medimos ~450 ms
      // de atraso entre a voz e a boca no app, quatro vezes o limite de
      // 100 ms que se percebe como dessincronia.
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
    // clique que comecou tudo, entao esta e a melhor chance de liberar.
    await this.tentarLiberarAudio()

    this.loja.altera({ fase: 'esperandoAvatar', aviso: null, erro: null })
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
        // Modo so' de voz: nunca chega faixa de video, e quem marca o inicio
        // da conversa e' o audio do agente. Sem este caminho, tres coisas
        // quebram de uma vez: a tela fica presa em "Chamando a IARA", o
        // rotulo de "falando" nunca acende - ele compara com
        // identidadeAvatar - e o agente espera o timeout do aperto de mao
        // antes de dar a saudacao, uns oito segundos de silencio.
        if (this.loja.atual.modo === 'voz') {
          if (faixa.kind !== Track.Kind.Audio) return
          if (this.identidadeAvatar) return
          this.identidadeAvatar = participante.identity
          this.loja.altera({ fase: 'ativa' })
          void this.avisarQueEstaPronto()
          return
        }

        if (faixa.kind !== Track.Kind.Video) return
        if (this.loja.atual.faixaAvatar) return

        // Renderiza apenas a primeira faixa de video remota. Se o motor de
        // avatar publicar mais de uma, ou se outro participante entrar,
        // ignoramos.
        this.identidadeAvatar = participante.identity
        this.loja.altera({ fase: 'ativa', faixaAvatar: faixa as RemoteVideoTrack })
        void this.avisarQueEstaPronto()
      })

      .on(RoomEvent.TrackUnsubscribed, (faixa: RemoteTrack) => {
        if (faixa !== (this.loja.atual.faixaAvatar as unknown as RemoteTrack)) return
        this.loja.altera({
          faixaAvatar: null,
          // Durante uma reconexao a faixa cai e volta. Rebaixar a fase aqui
          // faria a tela dizer "Chamando a IARA" por cima do aviso de
          // reconexao, contradizendo o proprio aviso.
          fase: this.loja.atual.fase === 'ativa' ? 'esperandoAvatar' : this.loja.atual.fase,
        })
      })

      .on(RoomEvent.ParticipantAttributesChanged, (_mudou, participante) => {
        this.lerEstadoDoAgente(participante)
      })

      .on(RoomEvent.ParticipantConnected, () => this.lerEstadoDeTodos(sala))

      .on(RoomEvent.ActiveSpeakersChanged, (falantes: Participant[]) => {
        // "Falando" sai daqui, e nao do atributo lk.agent.state.
        //
        // O agente marca "speaking" quando ENTREGA o audio ao motor de
        // avatar. Mas o motor ainda precisa renderizar e transmitir, entao o
        // rotulo acendia antes de a boca se mexer. Este evento vem da
        // energia de audio que realmente chegou aqui.
        const avatarFalando = falantes.some((p) => p.identity === this.identidadeAvatar)
        const atual = this.loja.atual
        if (avatarFalando) {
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
          fase: this.iaraJaChegou() ? 'ativa' : 'esperandoAvatar',
          aviso: null,
        })
      })

      .on(RoomEvent.Disconnected, () => void this.tratarQueda())

      .on(RoomEvent.MediaDevicesError, (erro: Error) => {
        console.error('erro de dispositivo de midia', erro)
      })
  }

  /**
   * A IARA ja chegou nesta conexao?
   *
   * Com imagem, o sinal e a faixa de video. So' na voz nao existe faixa de
   * video, e o sinal e ter reconhecido a identidade dela pelo audio. Usado
   * depois de reconectar: sem distinguir os dois casos, o modo de voz voltava
   * para "Chamando a IARA" e ficava preso ali, porque a faixa de video que a
   * condicao antiga procurava nunca iria aparecer.
   */
  private iaraJaChegou(): boolean {
    return this.loja.atual.modo === 'voz'
      ? Boolean(this.identidadeAvatar)
      : Boolean(this.loja.atual.faixaAvatar)
  }

  /**
   * Publica um atributo dizendo que o navegador ja esta recebendo o avatar.
   *
   * O agente espera por este sinal antes da primeira fala. E um handshake,
   * nao um atraso fixo: em rede boa a saudacao sai na hora, em rede ruim ela
   * espera o quanto for preciso em vez de falar para ninguem.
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

    // "Falando" e ignorado aqui de proposito: ele chega antes de o audio
    // sair no alto-falante e faria o rotulo acender cedo demais. Quem manda
    // nesse estado e o ActiveSpeakersChanged, que ouve o audio de verdade.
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

    // O SDK ja tem reconexao interna. Este laco cobre o caso em que ela
    // desiste: espacamos as tentativas para nao martelar o servidor.
    const espera = ESPERA_RECONEXAO[this.tentativa] ?? 7_000
    this.tentativa += 1
    this.loja.altera({
      fase: 'reconectando',
      aviso: 'Sem conexao, tentando de novo',
      faixaAvatar: null,
    })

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

  /** Volta para a tela inicial sem perder quem a pessoa e. */
  async reiniciar(): Promise<void> {
    this.encerradaPelaPessoa = true
    this.tentativa = 0
    this.credenciais = null
    this.identidadeAvatar = null
    await this.desligar()
    this.loja.altera({
      fase: 'inicio',
      agente: 'desconhecido',
      faixaAvatar: null,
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
    // A identidade do avatar vale por conexao, nao por conversa: numa
    // reconexao os participantes entram de novo e podem ter outra identidade.
    // No modo so' de voz isto e' o que permite reconhecer a IARA chegando
    // outra vez, porque ali nao existe faixa de video para servir de sinal.
    this.identidadeAvatar = null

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
      faixaAvatar: null,
      aviso: null,
      agente: 'desconhecido',
      audioBloqueado: false,
    })
  }

  private ligarCronometro(): void {
    if (this.cronometro !== null) return
    this.cronometro = setInterval(() => {
      this.loja.altera({ segundos: this.loja.atual.segundos + 1 })
    }, 1_000) as unknown as number
  }

  private desligarCronometro(): void {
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
      mensagem = 'O microfone esta sendo usado por outro programa. Feche a outra chamada e tente de novo.'
    } else {
      console.error('falha ao abrir o microfone', erro)
      mensagem = 'Nao consegui abrir o microfone.'
    }

    this.loja.altera({ fase: 'inicio', erro: mensagem, micNegado: true })
  }
}
