/**
 * Configuracao do cliente web.
 *
 * Nada aqui e segredo, e isso e proposital: tudo que esta num bundle de
 * navegador e publico, mesmo com minificacao. A chave do token server nunca
 * passa por aqui; quem a poe no header e o nginx, no caminho /api.
 */

/** Base das chamadas ao nosso servidor. O nginx reescreve /api para o token server. */
export const API_BASE = import.meta.env.VITE_API_BASE ?? '/api'

/**
 * Motor de avatar que esta versao pede: `heygen` (LiveAvatar), `bithuman`,
 * ou vazio para o padrao do servidor.
 *
 * Existe pelo mesmo motivo dos dois APKs: deixar o cliente comparar os dois
 * sem deploy no meio. Em producao fica vazio.
 */
export const MOTOR_AVATAR = import.meta.env.VITE_AVATAR_ENGINE ?? ''

/** Nome do motor do modo so' de voz, do lado do servidor. */
export const MOTOR_VOZ = 'voz'

/**
 * Modo so' de voz travado pelo endereco.
 *
 * O subdominio `voice.` serve o MESMO aplicativo, com a escolha de video
 * escondida. Nao existe segundo build nem segundo codigo: o cliente le o
 * proprio hostname. Dois sites separados significariam todo conserto feito
 * duas vezes, e tirariam a escolha entre video e voz de quem entra pelo
 * endereco principal.
 *
 * Isto decide apenas o que a tela OFERECE. Quem decide o motor de verdade e
 * o servidor, no instante em que reserva os minutos: senao bastaria editar o
 * que roda no navegador para gastar credito de voz abrindo video.
 */
function detectarVozFixa(): boolean {
  // Escotilha para desenvolvimento, onde o hostname e localhost.
  const forcado = import.meta.env.VITE_MODO_VOZ
  if (forcado !== undefined && forcado !== '') return forcado === '1' || forcado === 'true'
  if (typeof location === 'undefined') return false
  return /^voice\./i.test(location.hostname)
}

export const VOZ_FIXA = detectarVozFixa()

/**
 * Quanto esperar entre tentativas de reconexao, em ms.
 *
 * O SDK do LiveKit ja tem reconexao propria. Este laco cobre o caso em que
 * ela desiste, e os mesmos numeros do app para o comportamento ser igual nas
 * duas pontas.
 */
export const ESPERA_RECONEXAO = [1_000, 3_000, 7_000] as const

/** Chaves do sessionStorage. Ver `src/sessao.ts` para o porque de nao ser localStorage. */
export const CHAVE_TELEFONE = 'iara.telefone'
export const CHAVE_NOME = 'iara.nome'
export const CHAVE_CODIGO = 'iara.codigo'
