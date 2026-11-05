// Recusa o build se o texto visivel tiver caractere proibido pelo pedido:
// parenteses, asterisco e qualquer tipo de traco.
const c = require('./conteudo')

const PROIBIDOS = [
  ['parentese que abre', '('], ['parentese que fecha', ')'],
  ['asterisco', '*'], ['hifen', '-'],
  ['traco meio', '–'], ['traco longo', '—'],
]

const achados = []

function olhar(texto, onde) {
  if (typeof texto !== 'string') return
  for (const [nome, ch] of PROIBIDOS) {
    if (texto.includes(ch)) achados.push(`${nome} em ${onde}: ${texto.slice(0, 90)}`)
  }
}

function andar(valor, onde) {
  if (typeof valor === 'string') return olhar(valor, onde)
  if (Array.isArray(valor)) return valor.forEach((v, i) => andar(v, `${onde}[${i}]`))
  if (valor && typeof valor === 'object') {
    for (const [k, v] of Object.entries(valor)) {
      // Largura de coluna e nome de arquivo nao sao texto visivel. O nome de
      // arquivo tem hifen de proposito e nao pode reprovar o documento.
      if (k === 'colunas' || k === 'arquivo') continue
      andar(v, `${onde}.${k}`)
    }
  }
}

andar({ titulo: c.titulo, subtitulo: c.subtitulo, data: c.data, blocos: c.blocos }, 'guia')

if (achados.length) {
  console.error(`REPROVADO, ${achados.length} ocorrencia(s):`)
  achados.forEach((a) => console.error('  ' + a))
  process.exit(1)
}

// Conta de palavras, so' para saber o tamanho do documento.
let palavras = 0
andar.contar = true
JSON.stringify(c.blocos, (k, v) => {
  if (typeof v === 'string') palavras += v.split(/\s+/).filter(Boolean).length
  return v
})
console.log(`aprovado: nenhum parentese, asterisco ou traco. cerca de ${palavras} palavras.`)
