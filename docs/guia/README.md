# Guia do usuário

Os dois arquivos que vão para o cliente ficam em `docs/`:

```
docs/Guia do usuario IARA.pdf
docs/Guia do usuario IARA.docx
```

O nome do arquivo não tem acento de propósito: acento em nome de arquivo
costuma quebrar quando o documento viaja por email ou WhatsApp.

## A regra que manda no texto

O cliente pediu um texto sem parêntese, sem asterisco e sem traço, para não
ter cara de texto de máquina. Isso não é recomendação, é verificado:
`checar.js` recusa o build se qualquer um desses caracteres aparecer no texto
visível, e `conferir_docx.py` confere de novo dentro do `.docx` pronto.

Palavras com hífen entram nessa conta. Por isso o guia escreve email, e não a
forma com traço no meio.

## Por que existe uma fonte única

`conteudo.js` é o único lugar com texto. O `.docx` e o `.pdf` saem de
renderizadores diferentes que leem esse mesmo arquivo, então não existe a
chance de o Word dizer uma coisa e o PDF dizer outra. Mexa só nele.

## Refazer

```bash
npm install docx puppeteer-core          # nao ficam versionados
node capturar.js .                       # recaptura a web ao vivo, opcional
python preparar_img.py .                 # apara o vazio das capturas
node checar.js                           # recusa caractere proibido
node esperado.js                         # monta a lista de conferencia
node gerar-docx.js "../Guia do usuario IARA.docx"
node gerar-html.js guia.html
python conferir_docx.py "../Guia do usuario IARA.docx" esperado.json
```

O PDF sai do `guia.html` pelo Chrome, porque esta máquina não tem LibreOffice
nem Word:

```bash
chrome --headless=new --disable-gpu --no-pdf-header-footer \
  --print-to-pdf="...\Guia do usuario IARA.pdf" "file:///...guia.html"
```

O `--no-pdf-header-footer` não é detalhe: sem ele o Chrome carimba a data e o
caminho do arquivo local no rodapé de todas as páginas.

## Armadilhas que já custaram tempo

O Chrome em modo headless **trava a largura da janela em 500 px**. Capturar
com `--window-size=390,844` dá uma imagem de 390 px de largura mostrando só
parte de uma página desenhada com 500, o que parece um site quebrado e não é.
Por isso `capturar.js` usa `puppeteer-core` com emulação de aparelho, que é o
único jeito de o viewport ser mesmo o que se pediu. Ele também confere se a
página transborda na horizontal e diz na saída.

A captura do Android traz barra de status e barra de navegação, e o detector
de conteúdo as lê como conteúdo. `preparar_img.py` remove essas faixas por
medida fixa antes de procurar onde a tela começa e termina.

As figuras são dimensionadas pela **altura**, não pela largura: cada tela foi
aparada no próprio conteúdo e sobrou com proporção diferente, e só fixando a
altura as duas figuras de uma fileira começam e terminam na mesma linha.
