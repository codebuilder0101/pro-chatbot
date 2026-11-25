/**
 * Configuracao do cliente so' de voz.
 *
 * Nada aqui e' segredo, e isso e' proposital: tudo que esta num bundle de
 * navegador e' publico, mesmo com minificacao. A chave do token server nunca
 * passa por aqui; quem a poe no header e' o nginx, no caminho /api.
 */

/** Base das chamadas ao nosso servidor. O nginx reescreve /api para o token server. */
export const API_BASE = import.meta.env.VITE_API_BASE ?? '/api'

/**
 * Motor pedido ao servidor. Constante, nao configuravel.
 *
 * Este aplicativo e' o produto de voz. Nao existe escolha de motor aqui, e
 * isso tem consequencia em dinheiro: `voz` e' o unico valor que faz o token
 * server despachar para o worker sem avatar. Qualquer outro valor, inclusive
 * vazio, cai no worker com avatar de video, e a conversa sai pelo preco do
 * caro sem nada na tela denunciar.
 */
export const MOTOR = 'voz'

/**
 * Quanto esperar entre tentativas de reconexao, em ms.
 *
 * O SDK do LiveKit ja' tem reconexao propria. Este laco cobre o caso em que
 * ela desiste, e os mesmos numeros do avatar de video, para um relato do
 * cliente apontar para o mesmo lugar nos dois produtos.
 */
export const ESPERA_RECONEXAO = [1_000, 3_000, 7_000] as const

/** Chaves do sessionStorage. Ver `src/sessao.ts` para o porque de nao ser localStorage. */
export const CHAVE_TELEFONE = 'iara.telefone'
export const CHAVE_NOME = 'iara.nome'
export const CHAVE_CODIGO = 'iara.codigo'
