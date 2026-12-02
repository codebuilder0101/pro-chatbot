# IARA só de voz

Conversa por voz com a IARA, sem avatar de vídeo. **Produto separado** do
avatar de vídeo que mora em [`../web`](../web): pasta própria, build próprio,
bundle próprio, endereço próprio.

Nenhum arquivo é compartilhado entre os dois. Uma mudança aqui não atravessa
para lá sem alguém decidir que deve.

## O que os dois compartilham, e por quê

Só o servidor.

```
navegador  ──POST /api/session──▶  nginx  ──+x-api-key──▶  token server
    │         avatar_engine: voz     │                          │
    │                                │                      dispatch
    │                         vhost próprio                 (metadata)
    │                                                           ▼
    └──────────── WebRTC ────────────▶  LiveKit Cloud  ◀──── iara-voz ──▶ n8n
```

O cérebro é o mesmo fluxo do n8n, o registro de códigos de acesso é o mesmo
arquivo, o token server é o mesmo processo na 8099. Duplicar isso seria
duplicar o produto inteiro: todo conserto passaria a ser feito duas vezes, e
os dois nunca mais se encontrariam.

O que **não** é compartilhado: o site, o vhost, o certificado, a zona de rate
limit, o snippet com a chave, e o worker do agente.

## A decisão que explica o resto do código

**O motor é constante, e é ele que decide o custo da conversa.**

O token server escolhe para qual worker despachar pelo campo `avatar_engine`
do pedido. Este cliente manda `voz`, sempre, sem nada configurável
([`src/config.ts`](src/config.ts)). Qualquer outro valor, inclusive vazio,
faz o pedido cair no worker com avatar de vídeo: a conversa acontece
normalmente, a pessoa não vê diferença, e o minuto é cobrado pelo preço do
caro.

É a falha mais silenciosa que este produto pode ter. Por isso é a primeira
coisa testada em [`src/api.test.ts`](src/api.test.ts), e por isso o passo de
deploy confere o `<title>` do pacote publicado antes de dar por encerrado.

**Sem vídeo, quem anuncia que a IARA chegou é o áudio dela.** No avatar de
vídeo era a chegada da faixa de vídeo que tirava a tela da espera e
disparava o aperto de mão com o agente. Aqui é a faixa de áudio. Ver
[`src/sala.ts`](src/sala.ts).

**O atributo de prontidão continua se chamando `app.avatar_ready`**, mesmo
sem avatar. O agente é o mesmo processo nos dois produtos e espera por esse
nome exato antes da primeira fala. Renomear por elegância faria a saudação
sair oito segundos atrasada, sem erro nenhum para denunciar o motivo.

## Rodar em desenvolvimento

```bash
npm install --legacy-peer-deps

# A chave entra pelo ambiente de quem roda, imitando o nginx. Assim o código
# do cliente é idêntico em desenvolvimento e em produção.
export IARA_TOKEN_SERVER_KEY='<TOKEN_SERVER_SHARED_SECRET do server/.env>'
export IARA_TOKEN_SERVER=http://127.0.0.1:8080      # opcional, este é o padrão

npm run dev          # http://localhost:5181
```

A porta é 5181, e não 5180, para os dois aplicativos rodarem lado a lado na
mesma máquina.

> **`--legacy-peer-deps` não é preferência, é necessidade.** Sem ele, o npm
> 10.9 estoura com `Cannot read properties of null (reading 'edgesOut')` ao
> resolver os pares opcionais do vitest, e nenhum pacote é instalado. O erro
> não diz nada sobre vitest; a pilha aponta para `#loadPeerSet` do arborist.
> Confirmado nesta máquina em 24/11/2026, com e sem lockfile.

O microfone só é liberado em contexto seguro. `localhost` conta como seguro;
abrir pelo IP da máquina na rede local, não.

## Testes

```bash
npm test             # 36 testes de DOM com jsdom
npm run check        # type check
npm run build        # check + build de produção
```

> **O pool de workers do vitest está trocado de propósito.** Nesta máquina os
> pools `forks` e `threads` sobem o worker mas não entregam o estado global
> do vitest para dentro dele. O sintoma engana muito: o erro é
> `Cannot read properties of undefined (reading 'config')` apontando para a
> linha do `describe`, que parece defeito no teste. Não é. Um teste de uma
> linha falha igual, e falha também no aplicativo de vídeo, com outra
> instalação, o que prova que é da máquina e não do projeto.
>
> Para confirmar em dez segundos, em vez de repetir a investigação:
>
> ```bash
> npx vitest run <qualquer teste> --pool=forks      # quebra
> npx vitest run <qualquer teste> --pool=vmThreads  # passa
> ```
>
> `vmThreads` está fixado em [`vitest.config.ts`](vitest.config.ts).
> Para testes de DOM com jsdom, que é tudo o que há aqui, não muda nada no
> que está sendo testado.
>
> O aplicativo de vídeo em `../web` **ainda não tem essa linha**, então os
> testes dele continuam sem rodar nesta máquina. É uma linha de conserto, em
> arquivo de teste, sem efeito em produção. Não foi aplicada porque aquele
> produto não faz parte deste trabalho.

Os testes cobrem o que o type check não vê: que o motor pedido é sempre
`voz`, que nenhum `<video>` da tela da chamada pode receber faixa remota, que
o círculo de espera obedece à fase, que o rótulo de estado diz a verdade — num
produto sem imagem ele é a única pista visual —, que o código de acesso não
vaza para a barra de endereço, e que o rosto da IARA sobrevive a toda falha
possível da abertura.

## A abertura

O cliente pediu em 01/12/2026 um vídeo de uns três segundos, "exatamente onde
é o rosto da Iara", e mandou o vídeo que queria: partículas douradas que
giram, se juntam e viram um rosto.

**O rosto que se forma no vídeo original não é o da IARA.** É outra mulher,
outro cabelo, outro fundo. Por isso [`public/iara-reveal.mp4`](public/iara-reveal.mp4)
é o trecho de 2,6s a 5,9s do original, recortado em quadrado e sem áudio:
termina **antes** de qualquer traço de rosto ficar legível. Quem aparece
quando as partículas se dissipam é o retrato de verdade, que esteve lá o tempo
todo por baixo de um véu escuro. Tocar o vídeo inteiro trocaria a identidade
dela na frente da pessoa.

Onde toca:

| | |
|---|---|
| chamada | em toda ligação, enquanto a IARA não entra. Era o pior pedaço da tela: fundo parado e silêncio |
| entrada e início | uma vez por carregamento da página, para quem chegar primeiro |

A animação é de CSS, e o vídeo só acompanha. Se a rede engasgar, o véu abre no
prazo de qualquer jeito e o pior caso é um retrato parado, que é exatamente o
que havia antes. O estado sem classe nenhuma já é o retrato limpo, então
autoplay barrado, codec recusado e `prefers-reduced-motion` caem nele sozinhos.
Ver [`src/retratoReveal.ts`](src/retratoReveal.ts).

## Deploy

```bash
cd ../server
export VPS_HOST=... VPS_PASSWORD=...
python deploy/voz.py                      # build local, upload, nginx
python deploy/voz.py --pular-build        # só sobe o dist que já existe
```

Irmão de `deploy/web.py`, não substituto: subir um site nunca mexe no outro.

O build é local porque instalar Node no VPS que roda o agente de voz é pedir
para a produção competir por CPU com um bundler. O que viaja é um punhado
de arquivos estáticos.

### Para entrar no ar pela primeira vez

1. No Cloudflare, registro `A` de `voice` apontando para o VPS, **nuvem
   cinza**. Com a nuvem laranja o nome resolve para um IP da Cloudflare, o
   desafio HTTP-01 nunca chega ao nosso servidor e o certificado não sai.
2. No `.env` do VPS, `VOICE_DOMAIN=voice.iara.ia.br`.
3. `bash deploy/steps/10_agent_voz.sh` — sobe o worker `iara-voz` na porta
   8102. **Sem ele toda conversa aberta neste site acontece com avatar de
   vídeo e custa o preço do caro, sem erro na tela.** O passo 11 confere isso
   no fim e avisa.
4. `python deploy/voz.py` — build, upload, vhost e certificado.

## Variáveis

| | |
|---|---|
| `VITE_API_BASE` | base da API. Padrão `/api`, que é o que o nginx atende |

Uma só, e não é segredo. O motor não é configurável aqui de propósito: ver a
primeira seção.

## O que fica diferente do avatar de vídeo

| | avatar de vídeo | só voz |
|---|---|---|
| o que a pessoa vê | o rosto dela falando | retrato parado e um halo que pulsa |
| quem diz que ela chegou | a faixa de vídeo | a faixa de áudio |
| custo por minuto | caro, o avatar é o maior gasto | uma fração, o TTS passa a ser o maior gasto |
| worker | `iara` ou `iara-bithuman` | `iara-voz` |
| autoplay bloqueado | incômodo, dá para ver a boca se mexer | falha total, tela parada e silêncio |

A última linha é a que mais importa na hora de testar. Sem áudio este produto
não tem nada para mostrar, então o botão "Toque para ouvir a IARA" não é um
detalhe de acabamento.

## Limite conhecido

**Nada aqui foi testado com microfone e alto falante de verdade.** Os 36
testes cobrem lógica e DOM; não existe como exercitar captura de áudio, saída
de som nem a política de autoplay do navegador fora de um aparelho real. Num
produto cujo valor inteiro é o áudio, essa lacuna pesa mais do que pesaria no
avatar de vídeo.
