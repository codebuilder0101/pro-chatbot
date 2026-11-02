/**
 * Ajudinhas de DOM. Nao e um framework, e nao deveria virar um.
 *
 * O cliente tem quatro telas e uma maquina de estados pequena. Trocar isso
 * por React custaria um bundle inteiro e, mais caro, um ciclo de render que
 * recriaria o elemento <video> da chamada. Recriar o <video> derruba a
 * faixa do avatar no meio da conversa, que e o pior defeito possivel aqui.
 *
 * Por isso cada tela monta o DOM uma vez e expoe `atualizar`.
 */

type Filho = Node | string | null | undefined | false

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  atributos: Record<string, string> = {},
  ...filhos: Filho[]
): HTMLElementTagNameMap[K] {
  const elemento = document.createElement(tag)
  for (const [chave, valor] of Object.entries(atributos)) {
    if (chave === 'class') elemento.className = valor
    else elemento.setAttribute(chave, valor)
  }
  for (const filho of filhos) {
    if (filho === null || filho === undefined || filho === false) continue
    elemento.append(typeof filho === 'string' ? document.createTextNode(filho) : filho)
  }
  return elemento
}

/** Mostra ou esconde sem perder o elemento, para nao recriar nada. */
export function mostrar(elemento: HTMLElement, visivel: boolean): void {
  elemento.hidden = !visivel
}

/** Escreve texto so quando mudou, para nao mexer no DOM a cada segundo sem precisar. */
export function texto(elemento: HTMLElement, valor: string): void {
  if (elemento.textContent !== valor) elemento.textContent = valor
}

export function cronometro(segundos: number): string {
  const m = Math.floor(segundos / 60)
  const s = segundos % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/** Toda tela tem a mesma forma: um elemento e uma forma de refletir o estado. */
export interface Tela<E> {
  el: HTMLElement
  atualizar(estado: E): void
}
