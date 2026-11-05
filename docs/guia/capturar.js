// Captura as telas da web ao vivo, com emulacao de celular de verdade.
//
// O Chrome em modo headless trava a largura da janela em 500 px, entao uma
// captura por linha de comando corta a pagina. Com a emulacao de aparelho o
// viewport e o que a gente pede, e sai igual ao que a pessoa ve no celular.
//
// Nenhuma captura abre sessao de conversa: isso gastaria minutos do codigo.

const puppeteer = require('puppeteer-core')

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const SAIDA = process.argv[2]
const BASE = 'https://www.iara.ia.br'

const TELAS = [
  { nome: 'web-1-telefone', url: `${BASE}/?codigo=IARADEMO`,
    espera: '#telefone' },
  { nome: 'web-2-comecar', url: `${BASE}/?codigo=IARADEMO&telefone=11987654321&nome=Maria`,
    espera: 'button' },
]

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars'],
  })

  for (const tela of TELAS) {
    const page = await browser.newPage()
    await page.emulate({
      viewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 '
        + '(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    })
    await page.goto(tela.url, { waitUntil: 'networkidle0', timeout: 45000 })
    await page.waitForSelector(tela.espera, { timeout: 15000 })
    // O retrato e um webp que pode chegar depois do networkidle.
    await page.evaluate(() => Promise.all(
      Array.from(document.images).filter((i) => !i.complete)
        .map((i) => new Promise((r) => { i.onload = r; i.onerror = r })),
    ))
    await page.evaluate(() => document.activeElement && document.activeElement.blur())
    // O navegador desenha o anel de foco porque a navegacao veio de automacao,
    // nao porque a pessoa tocou ali. Sem isto a captura mostra uma moldura em
    // volta de um botao qualquer, que ninguem ve no uso normal.
    await page.addStyleTag({ content: '*:focus, *:focus-visible { outline: none !important; }' })
    await new Promise((r) => setTimeout(r, 600))

    const largura = await page.evaluate(() => window.innerWidth)
    const transborda = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    await page.screenshot({ path: `${SAIDA}/${tela.nome}.png` })
    console.log(`${tela.nome}: viewport ${largura}px, transborda na horizontal: ${transborda}`)
    await page.close()
  }

  await browser.close()
})().catch((e) => { console.error(e.message); process.exit(1) })
