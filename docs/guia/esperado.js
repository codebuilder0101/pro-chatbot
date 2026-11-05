// Monta a lista do que tem de estar dentro do .docx, na ordem, para o
// conferir_docx.py comparar. Serve para pegar texto perdido no caminho.
const fs = require('fs')
const g = require('./conteudo')

const frases = [g.titulo, g.subtitulo, g.data]
let tabelas = 0
let itens = 0
let figuras = 0

for (const b of g.blocos) {
  switch (b.t) {
    case 'tabela':
      tabelas++
      b.cabecalho.forEach((t) => { if (t) frases.push(t) })
      b.linhas.forEach((l) => l.forEach((t) => frases.push(t)))
      break
    case 'figuras':
      // No Word cada fileira de figuras tambem e' uma tabela, sem borda.
      tabelas++
      figuras += b.itens.length
      b.itens.forEach((f) => frases.push(f.legenda))
      break
    case 'passos':
    case 'marcadores':
      itens += b.itens.length
      b.itens.forEach((t) => frases.push(t))
      break
    default:
      frases.push(b.texto)
  }
}

fs.writeFileSync('esperado.json', JSON.stringify(
  { frases, tabelas, itens_de_lista: itens, figuras }, null, 1,
))
console.log(`esperado: ${frases.length} frases, ${tabelas} tabelas, ${itens} itens de lista, ${figuras} figuras`)
