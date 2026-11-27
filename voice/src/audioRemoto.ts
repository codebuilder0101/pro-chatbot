/**
 * Toca a faixa de audio da IARA.
 *
 * **Por que isto existe como arquivo proprio.** Em 27/11/2026 este produto
 * foi para producao mudo. A sala conectava, o agente respondia, os rotulos
 * "ouvindo", "pensando" e "falando" mudavam na tela, e nao saia som nenhum.
 *
 * A causa foi uma suposicao minha errada: que o SDK do LiveKit toca faixa
 * remota sozinho. Ele nao toca. Assinar a faixa entrega os dados, e so'.
 * Enquanto ela nao estiver presa a um elemento de midia que esteja no
 * documento, o navegador nao reproduz nada, e **nada denuncia o problema**:
 * nem o console, nem o log do servidor, porque dos dois lados esta tudo
 * correto.
 *
 * No avatar de video o mesmo erro seria impossivel, porque la' a faixa e'
 * presa ao `<video>` para mostrar o rosto e o audio vai junto de carona.
 * Num produto so' de voz o passo precisa existir por conta propria, e e'
 * justamente o passo que nenhum teste de tela pega, porque a tela fica
 * perfeita.
 */

/** O minimo que precisamos de uma faixa remota. Facilita testar sem o SDK. */
export interface FaixaTocavel {
  attach(): HTMLMediaElement
  detach(elemento: HTMLMediaElement): unknown
}

/** A faixa tocando e o elemento que a toca. Andam sempre em par. */
export interface AudioPreso {
  faixa: FaixaTocavel
  elemento: HTMLMediaElement
}

/**
 * Prende a faixa num elemento e o poe no documento.
 *
 * O `attach()` do SDK cria o elemento, liga a faixa e ja' pede para tocar. O
 * que ele nao faz e' coloca-lo na pagina, e e' isso que faltava: um elemento
 * fora do documento e' descartavel para o navegador, e no Safari do iPhone
 * ele simplesmente nao toca.
 *
 * O elemento fica invisivel de proposito. Nao ha controle de audio para a
 * pessoa: pausar o som no meio de uma conversa por voz nao e' recurso, e quem
 * quer silencio desliga o microfone ou encerra.
 */
export function prenderAudio(faixa: FaixaTocavel, dono: HTMLElement = document.body): AudioPreso {
  const elemento = faixa.attach()
  elemento.autoplay = true
  // Em iOS, midia sem isto pode ser promovida para tela cheia nativa.
  elemento.setAttribute('playsinline', '')
  elemento.style.display = 'none'
  dono.appendChild(elemento)
  return { faixa, elemento }
}

/**
 * Solta a faixa e tira o elemento do documento.
 *
 * Seguro de chamar com `null` e seguro de chamar duas vezes. Um elemento
 * esquecido no documento continua tocando por cima da conversa seguinte, que
 * e' o sintoma mais confuso que este produto poderia ter.
 */
export function soltarAudio(preso: AudioPreso | null): null {
  if (!preso) return null
  try {
    preso.faixa.detach(preso.elemento)
  } catch {
    // Faixa ja' encerrada pelo SDK. O que importa e' tirar o elemento.
  }
  preso.elemento.remove()
  return null
}
