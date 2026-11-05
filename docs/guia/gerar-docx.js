// Renderiza o guia em .docx a partir de conteudo.js.
const fs = require('fs')
const guia = require('./conteudo')
const path = require('path')
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, ImageRun,
  Table, TableRow, TableCell, WidthType, ShadingType, BorderStyle,
  LevelFormat, convertInchesToTwip,
} = require('docx')

const PASTA_IMG = path.join(__dirname, 'img')

// As capturas sao dimensionadas pela ALTURA, 85 mm, e nao pela largura. Cada
// tela foi aparada no seu proprio conteudo e sobrou com proporcao diferente;
// fixando a altura, as duas figuras de uma mesma fileira comecam e terminam
// na mesma linha, em vez de uma sobrar embaixo da outra.
const ALTURA_FIGURA = 321 // 85 mm a 96 pontos por polegada

function tamanhoDoPng(arquivo) {
  const buf = fs.readFileSync(arquivo)
  if (buf.toString('ascii', 1, 4) !== 'PNG') throw new Error('nao e PNG: ' + arquivo)
  return { largura: buf.readUInt32BE(16), altura: buf.readUInt32BE(20) }
}

const ROXO = '6E4FBF'
const TINTA = '171029'
const BRUMA = 'EDE7FA'
const LINHA = 'D9D2EC'
const CINZA = '6B6480'
const LARGURA = 9026 // A4 menos as margens de 1 polegada

// Cada lista numerada ganha a sua referencia, senao a contagem continua de
// uma lista para a outra em vez de voltar ao 1.
const refsPassos = []
guia.blocos.forEach((b, i) => { if (b.t === 'passos') refsPassos.push(`passos${i}`) })

function corpo(texto, { negrito = false, cor = TINTA, tamanho = 22, depois = 140 } = {}) {
  return new Paragraph({
    spacing: { after: depois, line: 300 },
    children: [new TextRun({ text: texto, bold: negrito, color: cor, size: tamanho, font: 'Calibri' })],
  })
}

function celula(texto, larg, { cabecalho = false, negrito = false } = {}) {
  return new TableCell({
    width: { size: larg, type: WidthType.DXA },
    shading: cabecalho ? { type: ShadingType.CLEAR, fill: BRUMA, color: 'auto' } : undefined,
    margins: { top: 110, bottom: 110, left: 140, right: 140 },
    children: [new Paragraph({
      spacing: { after: 0, line: 280 },
      children: [new TextRun({
        text: texto,
        bold: cabecalho || negrito,
        color: cabecalho ? ROXO : TINTA,
        size: 21,
        font: 'Calibri',
      })],
    })],
  })
}

function tabela(bloco) {
  const borda = { style: BorderStyle.SINGLE, size: 4, color: LINHA }
  const colunas = bloco.colunas
  return new Table({
    columnWidths: colunas,
    width: { size: LARGURA, type: WidthType.DXA },
    borders: {
      top: borda, bottom: borda, left: borda, right: borda,
      insideHorizontal: borda, insideVertical: borda,
    },
    rows: [
      new TableRow({
        tableHeader: true,
        children: bloco.cabecalho.map((t, i) => celula(t, colunas[i], { cabecalho: true })),
      }),
      ...bloco.linhas.map((linha) => new TableRow({
        children: linha.map((t, i) => celula(t, colunas[i], { negrito: i === 0 })),
      })),
    ],
  })
}

// As figuras vao numa tabela sem borda, que e' como o Word poe duas imagens
// lado a lado sem elas escorregarem uma para baixo da outra.
function figuras(bloco) {
  const semBorda = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
  const larguraCelula = Math.floor(LARGURA / bloco.itens.length)

  const celulas = bloco.itens.map((f) => {
    const arquivo = path.join(PASTA_IMG, f.arquivo)
    const { largura, altura } = tamanhoDoPng(arquivo)
    const larguraExibida = Math.round(ALTURA_FIGURA * largura / altura)
    return new TableCell({
      width: { size: larguraCelula, type: WidthType.DXA },
      margins: { top: 60, bottom: 60, left: 80, right: 80 },
      borders: { top: semBorda, bottom: semBorda, left: semBorda, right: semBorda },
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 60 },
          children: [new ImageRun({
            type: 'png',
            data: fs.readFileSync(arquivo),
            transformation: { width: larguraExibida, height: ALTURA_FIGURA },
          })],
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 0, line: 240 },
          children: [new TextRun({ text: f.legenda, size: 17, color: CINZA, font: 'Calibri' })],
        }),
      ],
    })
  })

  return new Table({
    columnWidths: bloco.itens.map(() => larguraCelula),
    width: { size: larguraCelula * bloco.itens.length, type: WidthType.DXA },
    alignment: AlignmentType.CENTER,
    borders: {
      top: semBorda, bottom: semBorda, left: semBorda, right: semBorda,
      insideHorizontal: semBorda, insideVertical: semBorda,
    },
    rows: [new TableRow({ cantSplit: true, children: celulas })],
  })
}

let usados = 0
const filhos = []

filhos.push(new Paragraph({ text: guia.titulo, heading: HeadingLevel.TITLE }))
filhos.push(corpo(guia.subtitulo, { cor: ROXO, tamanho: 26, depois: 60 }))
filhos.push(corpo(guia.data, { cor: CINZA, tamanho: 20, depois: 60 }))
filhos.push(new Paragraph({
  border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: LINHA, space: 8 } },
  spacing: { after: 300 },
  children: [],
}))

for (const b of guia.blocos) {
  switch (b.t) {
    case 'h1':
      filhos.push(new Paragraph({ text: b.texto, heading: HeadingLevel.HEADING_1 }))
      break
    case 'h2':
      filhos.push(new Paragraph({ text: b.texto, heading: HeadingLevel.HEADING_2 }))
      break
    case 'p':
      filhos.push(corpo(b.texto, { negrito: !!b.negrito }))
      break
    case 'destaque':
      filhos.push(new Paragraph({
        spacing: { after: 160, line: 300 },
        shading: { type: ShadingType.CLEAR, fill: BRUMA, color: 'auto' },
        indent: { left: 160, right: 160 },
        border: {
          top: { style: BorderStyle.SINGLE, size: 2, color: BRUMA, space: 6 },
          bottom: { style: BorderStyle.SINGLE, size: 2, color: BRUMA, space: 6 },
          left: { style: BorderStyle.SINGLE, size: 2, color: BRUMA, space: 6 },
          right: { style: BorderStyle.SINGLE, size: 2, color: BRUMA, space: 6 },
        },
        children: [new TextRun({ text: b.texto, bold: true, color: ROXO, size: 22, font: 'Consolas' })],
      }))
      break
    case 'nota':
      filhos.push(corpo(b.texto, { cor: CINZA }))
      break
    case 'passos': {
      const ref = refsPassos[usados++]
      for (const item of b.itens) {
        filhos.push(new Paragraph({
          numbering: { reference: ref, level: 0 },
          spacing: { after: 110, line: 300 },
          children: [new TextRun({ text: item, size: 22, color: TINTA, font: 'Calibri' })],
        }))
      }
      filhos.push(new Paragraph({ spacing: { after: 60 }, children: [] }))
      break
    }
    case 'marcadores':
      for (const item of b.itens) {
        filhos.push(new Paragraph({
          numbering: { reference: 'lista', level: 0 },
          spacing: { after: 110, line: 300 },
          children: [new TextRun({ text: item, size: 22, color: TINTA, font: 'Calibri' })],
        }))
      }
      filhos.push(new Paragraph({ spacing: { after: 60 }, children: [] }))
      break
    case 'tabela':
      filhos.push(new Paragraph({ spacing: { after: 60 }, children: [] }))
      filhos.push(tabela(b))
      filhos.push(new Paragraph({ spacing: { after: 160 }, children: [] }))
      break
    case 'figuras':
      filhos.push(new Paragraph({ spacing: { after: 60 }, children: [] }))
      filhos.push(figuras(b))
      filhos.push(new Paragraph({ spacing: { after: 140 }, children: [] }))
      break
    default:
      throw new Error('bloco desconhecido: ' + b.t)
  }
}

const recuo = { paragraph: { indent: { left: convertInchesToTwip(0.33), hanging: convertInchesToTwip(0.23) } } }

const doc = new Document({
  creator: 'IARA',
  title: 'Guia do usuario IARA',
  description: 'Como entrar e conversar com a IARA',
  numbering: {
    config: [
      {
        reference: 'lista',
        levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: recuo }],
      },
      ...refsPassos.map((ref) => ({
        reference: ref,
        levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: recuo }],
      })),
    ],
  },
  styles: {
    default: {
      document: { run: { font: 'Calibri', size: 22, color: TINTA } },
      title: {
        run: { font: 'Calibri', size: 52, bold: true, color: ROXO },
        paragraph: { spacing: { before: 0, after: 100 }, keepNext: true },
      },
      heading1: {
        run: { font: 'Calibri', size: 30, bold: true, color: ROXO },
        paragraph: { spacing: { before: 380, after: 150 }, keepNext: true },
      },
      heading2: {
        run: { font: 'Calibri', size: 24, bold: true, color: TINTA },
        paragraph: { spacing: { before: 240, after: 110 }, keepNext: true },
      },
    },
  },
  sections: [{
    properties: { page: { margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } },
    children: filhos,
  }],
})

Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync(process.argv[2], buf)
  console.log('docx gerado:', process.argv[2], buf.length, 'bytes')
})
