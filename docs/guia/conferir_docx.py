"""Confere o .docx sem precisar do Word.

Nao da' para abrir o arquivo nesta maquina, entao a conferencia e' pelo que o
Word vai ler: extrai o texto do document.xml na ordem em que aparece e compara
com o conteudo que pedimos, frase por frase. Pega texto faltando, texto
trocado de lugar e tabela que nao virou tabela.
"""

import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"

caminho = sys.argv[1]
esperado = json.load(open(sys.argv[2], encoding="utf-8"))

with zipfile.ZipFile(caminho) as z:
    nomes = set(z.namelist())
    doc = ET.fromstring(z.read("word/document.xml"))

falhas = []

for parte in ("word/document.xml", "word/styles.xml", "word/numbering.xml"):
    if parte not in nomes:
        falhas.append(f"falta a parte {parte} dentro do arquivo")


def texto_do_paragrafo(p):
    return "".join(t.text or "" for t in p.iter(f"{W}t"))


# Percorre o corpo na ordem, separando o que e' paragrafo do que e' tabela.
corpo = doc.find(f"{W}body")
achado = []
tabelas = 0
for filho in corpo:
    if filho.tag == f"{W}p":
        t = texto_do_paragrafo(filho).strip()
        if t:
            achado.append(t)
    elif filho.tag == f"{W}tbl":
        tabelas += 1
        for linha in filho.iter(f"{W}tr"):
            for celula in linha.findall(f"{W}tc"):
                t = "".join(x.text or "" for x in celula.iter(f"{W}t")).strip()
                if t:
                    achado.append(t)

if tabelas != esperado["tabelas"]:
    falhas.append(f"tabelas: esperava {esperado['tabelas']}, achei {tabelas}")

# Comparacao na ordem: cada frase esperada tem de aparecer depois da anterior.
pos = 0
for frase in esperado["frases"]:
    try:
        pos = achado.index(frase, pos) + 1
    except ValueError:
        if frase in achado:
            falhas.append(f"fora de ordem: {frase[:70]}")
        else:
            falhas.append(f"faltando: {frase[:70]}")

# Nada de caractere proibido no texto que o Word vai mostrar.
proibidos = {"(": "parentese", ")": "parentese", "*": "asterisco", "-": "hifen",
             "–": "traco", "—": "traco"}
for t in achado:
    for ch, nome in proibidos.items():
        if ch in t:
            falhas.append(f"{nome} no texto: {t[:70]}")

# Listas numeradas e com marcador precisam estar ligadas a uma numeracao.
numeradas = len([p for p in doc.iter(f"{W}numPr")])
if numeradas < esperado["itens_de_lista"]:
    falhas.append(f"itens de lista: esperava {esperado['itens_de_lista']}, achei {numeradas}")

# As capturas de tela precisam estar embutidas, e nao apenas referenciadas.
embutidas = len([n for n in nomes if n.startswith("word/media/")])
if embutidas != esperado["figuras"]:
    falhas.append(f"imagens embutidas: esperava {esperado['figuras']}, achei {embutidas}")
desenhos = len([d for d in doc.iter(f"{W}drawing")])
if desenhos != esperado["figuras"]:
    falhas.append(f"imagens posicionadas no texto: esperava {esperado['figuras']}, achei {desenhos}")

if falhas:
    print(f"REPROVADO, {len(falhas)} problema(s):")
    for f in falhas:
        print("  " + f)
    raise SystemExit(1)

print(f"aprovado: {len(achado)} trechos de texto na ordem certa, "
      f"{tabelas} tabelas, {numeradas} itens de lista, partes do pacote completas.")
