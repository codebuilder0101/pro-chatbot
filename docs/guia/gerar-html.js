// Renderiza o guia em HTML para o Chrome imprimir em PDF.
// Mesmo conteudo.js do .docx, para os dois arquivos dizerem a mesma coisa.
const fs = require('fs')
const guia = require('./conteudo')

const esc = (s) => s
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')

const LARGURA_TOTAL = 9026

const partes = []
for (const b of guia.blocos) {
  switch (b.t) {
    case 'h1': partes.push(`<h1>${esc(b.texto)}</h1>`); break
    case 'h2': partes.push(`<h2>${esc(b.texto)}</h2>`); break
    case 'p': partes.push(`<p${b.negrito ? ' class="forte"' : ''}>${esc(b.texto)}</p>`); break
    case 'destaque': partes.push(`<p class="destaque">${esc(b.texto)}</p>`); break
    case 'nota': partes.push(`<p class="nota">${esc(b.texto)}</p>`); break
    case 'passos':
      partes.push('<ol>' + b.itens.map((i) => `<li>${esc(i)}</li>`).join('') + '</ol>')
      break
    case 'marcadores':
      partes.push('<ul>' + b.itens.map((i) => `<li>${esc(i)}</li>`).join('') + '</ul>')
      break
    case 'figuras': {
      const figs = b.itens.map((f) =>
        `<figure><img src="img/${f.arquivo}" alt=""><figcaption>${esc(f.legenda)}</figcaption></figure>`,
      ).join('')
      partes.push(`<div class="figuras">${figs}</div>`)
      break
    }
    case 'tabela': {
      // As mesmas proporcoes de coluna do .docx, em porcentagem.
      const cols = b.colunas.map((c) => `<col style="width:${(c / LARGURA_TOTAL * 100).toFixed(2)}%">`).join('')
      const cab = b.cabecalho.map((t) => `<th>${esc(t)}</th>`).join('')
      const corpo = b.linhas.map((linha) =>
        '<tr>' + linha.map((t, i) => `<td${i === 0 ? ' class="rotulo"' : ''}>${esc(t)}</td>`).join('') + '</tr>',
      ).join('')
      partes.push(`<table><colgroup>${cols}</colgroup><thead><tr>${cab}</tr></thead><tbody>${corpo}</tbody></table>`)
      break
    }
    default: throw new Error('bloco desconhecido: ' + b.t)
  }
}

const html = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<title>${esc(guia.titulo)}</title>
<style>
  @page { size: A4; margin: 25mm 25mm 22mm 25mm; }
  :root {
    --roxo: #6E4FBF;
    --tinta: #171029;
    --bruma: #EDE7FA;
    --linha: #D9D2EC;
    --cinza: #6B6480;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: Calibri, "Segoe UI", Arial, sans-serif;
    font-size: 11pt;
    line-height: 1.5;
    color: var(--tinta);
    text-align: left;
  }
  h1.titulo {
    font-size: 26pt;
    color: var(--roxo);
    margin: 0 0 4pt;
    line-height: 1.15;
  }
  .subtitulo { font-size: 13pt; color: var(--roxo); margin: 0 0 2pt; }
  .data { font-size: 10pt; color: var(--cinza); margin: 0 0 10pt; }
  .regua { border: 0; border-top: 1px solid var(--linha); margin: 0 0 16pt; }
  h1 {
    font-size: 15pt;
    color: var(--roxo);
    margin: 20pt 0 7pt;
    line-height: 1.2;
    break-after: avoid;
    page-break-after: avoid;
  }
  h2 {
    font-size: 12pt;
    color: var(--tinta);
    margin: 13pt 0 5pt;
    break-after: avoid;
    page-break-after: avoid;
  }
  p { margin: 0 0 7pt; }
  p.forte { font-weight: 700; }
  p.nota { color: var(--cinza); }
  p.destaque {
    font-family: Consolas, "Courier New", monospace;
    font-weight: 700;
    color: var(--roxo);
    background: var(--bruma);
    border-radius: 3pt;
    padding: 6pt 9pt;
    margin: 0 0 9pt;
  }
  ol, ul { margin: 0 0 9pt; padding-left: 18pt; }
  li { margin: 0 0 4pt; }
  .figuras {
    display: flex;
    gap: 10mm;
    justify-content: center;
    margin: 8pt 0 12pt;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  figure { margin: 0; max-width: 72mm; }
  figure img {
    height: 85mm;
    width: auto;
    display: block;
    border: 0.5pt solid var(--linha);
    border-radius: 2mm;
  }
  figcaption {
    font-size: 8.5pt;
    color: var(--cinza);
    margin-top: 3pt;
    line-height: 1.35;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    margin: 6pt 0 12pt;
    font-size: 10.5pt;
  }
  /* A tabela pode partir entre paginas, igual ao Word, mas o cabecalho se
     repete e nenhuma linha e' cortada ao meio. Prendendo a tabela inteira,
     uma tabela grande empurrava meia pagina em branco na frente dela. */
  thead { display: table-header-group; }
  th, td {
    border: 0.5pt solid var(--linha);
    padding: 5pt 7pt;
    vertical-align: top;
    text-align: left;
  }
  th { background: var(--bruma); color: var(--roxo); font-weight: 700; }
  td.rotulo { font-weight: 700; }
  tr { break-inside: avoid; page-break-inside: avoid; }
</style>
</head>
<body>
<h1 class="titulo">${esc(guia.titulo)}</h1>
<p class="subtitulo">${esc(guia.subtitulo)}</p>
<p class="data">${esc(guia.data)}</p>
<hr class="regua">
${partes.join('\n')}
</body>
</html>
`

fs.writeFileSync(process.argv[2], html, 'utf8')
console.log('html gerado:', process.argv[2], html.length, 'bytes')
