/**
 * Conversa com o nosso servidor. Uma rota so: pedir uma sessao.
 *
 * O cliente web e fino pelo mesmo motivo do app: nenhuma regra de conversa,
 * nenhum prompt, nenhuma chave de fornecedor. Ele pede credencial de sala,
 * entra, publica o microfone e desenha o video que aparecer.
 */

import { API_BASE, MOTOR_AVATAR, MOTOR_VOZ } from './config'
import type { Modo } from './estado'

export interface Credenciais {
  livekitUrl: string
  token: string
  sala: string
  validadeS: number
}

/** Erro com mensagem ja pronta para a tela, e o status para quem precisa decidir. */
export class ErroDeServidor extends Error {
  constructor(
    readonly status: number,
    mensagem: string,
    readonly esperaS = 0,
  ) {
    super(mensagem)
    this.name = 'ErroDeServidor'
  }
}

interface RespostaToken {
  livekit_url?: string
  token?: string
  room?: string
  expires_in_s?: number
  detail?: string
}

/**
 * Mensagem por status.
 *
 * O servidor manda `detail` em portugues nos casos que a pessoa resolve
 * sozinha, e a gente mostra o texto dele. Nos outros, uma frase nossa: o
 * texto cru de um 500 nao ajuda ninguem e pode vazar detalhe de servidor.
 */
function mensagemDoStatus(status: number, detalhe: string): string {
  if (detalhe && (status === 403 || status === 422 || status === 429)) return detalhe
  switch (status) {
    case 401:
      return 'Este site nao esta autorizado a abrir conversas. Avise o suporte.'
    case 403:
      return 'A sua empresa esta sem acesso no momento. Fale com quem contratou a IARA.'
    case 503:
      return 'A IARA esta indisponivel agora. Tente de novo em alguns minutos.'
    default:
      return 'Nao consegui falar com o servidor.'
  }
}

export async function pedirSessao(dados: {
  telefone: string
  nome: string
  codigo: string
  modo: Modo
}): Promise<Credenciais> {
  // O modo escolhido decide o motor, e o motor decide para qual worker o
  // servidor despacha. No modo com imagem seguimos mandando MOTOR_AVATAR, que
  // e' vazio em producao e so' tem valor nos builds de comparacao.
  const motor = dados.modo === 'voz' ? MOTOR_VOZ : MOTOR_AVATAR

  let resposta: Response
  try {
    resposta = await fetch(`${API_BASE}/session`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        telefone: dados.telefone,
        nome: dados.nome,
        access_code: dados.codigo,
        avatar_engine: motor,
      }),
    })
  } catch {
    // fetch so rejeita por rede ou CORS. Qualquer resposta do servidor,
    // inclusive 500, chega como resolvida.
    throw new ErroDeServidor(0, 'Sem conexao com a internet. Confira a sua rede.')
  }

  let corpo: RespostaToken = {}
  try {
    corpo = (await resposta.json()) as RespostaToken
  } catch {
    // Resposta sem JSON: nginx fora do ar, gateway no meio, pagina de erro.
  }

  if (!resposta.ok) {
    const espera = Number(resposta.headers.get('Retry-After') ?? 0)
    throw new ErroDeServidor(
      resposta.status,
      mensagemDoStatus(resposta.status, corpo.detail ?? ''),
      Number.isFinite(espera) ? espera : 0,
    )
  }

  if (!corpo.livekit_url || !corpo.token || !corpo.room) {
    throw new ErroDeServidor(resposta.status, 'O servidor respondeu sem credencial de sala.')
  }

  return {
    livekitUrl: corpo.livekit_url,
    token: corpo.token,
    sala: corpo.room,
    validadeS: corpo.expires_in_s ?? 0,
  }
}
