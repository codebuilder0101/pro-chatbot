"""Prepara as capturas para o guia: apara o vazio e padroniza a largura.

As telas do celular tem muito fundo liso em cima e embaixo, e levar esse
vazio para o documento empurrava o par de figuras para a pagina seguinte,
deixando meia pagina em branco.

O corte e' por conteudo, nao por numero chutado: o fundo e' um degrade, entao
cada linha de pixels do fundo varia pouco na horizontal, enquanto uma linha
com texto ou botao varia muito. Onde a variacao passa do limiar, tem conteudo.
"""

import pathlib
import sys

from PIL import Image, ImageStat

SP = pathlib.Path(sys.argv[1])
REPO = pathlib.Path(r"C:\github_storage\pro-chatbot\docs\screenshots")
DESTINO = SP / "img"
DESTINO.mkdir(exist_ok=True)

LARGURA_FINAL = 620
MARGEM = 36       # pixels de respiro depois do corte
LIMIAR = 6.0      # desvio padrao horizontal que ja' conta como conteudo

# A captura do Android traz a barra de status em cima, com relogio e bateria,
# e a barra de navegacao embaixo. As duas tem contraste alto e o detector as
# leria como conteudo, entao saem antes por medida fixa. Nada do aplicativo
# mora nessas faixas, e para o guia elas so' tiram espaco.
TIRA_BARRAS_ANDROID = 110

FONTES = [
    (SP / "web-1-telefone.png", "web-1-telefone", 0),
    (SP / "web-2-comecar.png", "web-2-comecar", 0),
    (REPO / "1-entrar.png", "app-1-entrar", TIRA_BARRAS_ANDROID),
    (REPO / "2-criar-conta.png", "app-2-criar-conta", TIRA_BARRAS_ANDROID),
    (REPO / "3-conectada.png", "app-3-inicio", TIRA_BARRAS_ANDROID),
    (REPO / "4-conversa.png", "app-4-conversa", TIRA_BARRAS_ANDROID),
]


def faixa_com_conteudo(im: Image.Image) -> tuple[int, int]:
    cinza = im.convert("L")
    largura, altura = cinza.size
    primeira, ultima = None, None
    for y in range(altura):
        linha = cinza.crop((0, y, largura, y + 1))
        if ImageStat.Stat(linha).stddev[0] >= LIMIAR:
            if primeira is None:
                primeira = y
            ultima = y
    if primeira is None:
        return 0, altura
    return primeira, ultima + 1


for origem, nome, barras in FONTES:
    im = Image.open(origem).convert("RGB")
    if barras:
        im = im.crop((0, barras, im.width, im.height - barras))
    topo, base = faixa_com_conteudo(im)
    topo = max(0, topo - MARGEM)
    base = min(im.height, base + MARGEM)
    cortada = im.crop((0, topo, im.width, base))

    alt = round(cortada.height * LARGURA_FINAL / cortada.width)
    cortada = cortada.resize((LARGURA_FINAL, alt), Image.LANCZOS)
    destino = DESTINO / f"{nome}.png"
    cortada.save(destino, optimize=True)
    print(f"{nome}: {im.width}x{im.height} -> corte {topo}..{base} -> "
          f"{LARGURA_FINAL}x{alt}  proporcao {alt / LARGURA_FINAL:.2f}  "
          f"{destino.stat().st_size // 1024} KB")
