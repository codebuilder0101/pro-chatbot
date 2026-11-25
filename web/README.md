# IARA web

A mesma conversa por voz do aplicativo, dentro do navegador. Entrada por
telefone, sem conta e sem SMS.

## Como ela se encaixa

```
navegador  ──POST /api/session──▶  nginx  ──+x-api-key──▶  token server
    │                                                           │
    │                                                      dispatch
    │                                                     (metadata)
    │                                                           ▼
    └──────────── WebRTC ────────────▶  LiveKit Cloud  ◀──── agente ──▶ n8n
                                              ▲
                                       motor de avatar
```

O cliente web é fino de propósito, igual ao app: nenhuma regra de conversa,
nenhum prompt, nenhuma chave de fornecedor. Ele pede credencial de sala,
entra, publica o microfone e desenha o vídeo que aparecer. O cérebro continua
sendo o fluxo do n8n.

## As três decisões que explicam o resto do código

**A chave não mora no navegador.** Qualquer coisa que entre num bundle de
JavaScript é pública, com ou sem minificação. O navegador chama
`/api/session` de mão vazia e quem põe o `x-api-key` é o nginx, no caminho
para o `127.0.0.1`. Por isso `/api/session` é a única rota proxiada: mandar
`/api/` inteiro para o Python entregaria `/token` e `/auth/` com a chave
injetada, e aí qualquer visitante pularia o login do aplicativo.

**O telefone identifica, o código autoriza.** O fluxo do n8n procura a pessoa
pelo telefone e decide plano pago ou gratuito, mas isso acontece *depois* de
a conversa abrir, e cada minuto de avatar é pago. Então o código da empresa
vem no link que ela distribui, `?codigo=XXXX`, fica guardado na guia, e a
pessoa digita somente o telefone. Quem chega sem código no link vê o campo e
digita uma vez.

**O endpoint é separado do `/token`.** O `/token`, com banco ligado, exige
sessão de conta. Se a entrada sem conta fosse um `if` dentro dele, a porta
aberta valeria também para o app.

## Rodar em desenvolvimento

```bash
npm install

# A chave entra pelo ambiente de quem roda, imitando o nginx. Assim o código
# do cliente é idêntico em desenvolvimento e em produção.
export IARA_TOKEN_SERVER_KEY='<TOKEN_SERVER_SHARED_SECRET do server/.env>'
export IARA_TOKEN_SERVER=http://127.0.0.1:8080      # opcional, este é o padrão

npm run dev          # http://localhost:5180
```

O microfone só é liberado em contexto seguro. `localhost` conta como seguro;
abrir pelo IP da máquina na rede local, não.

## Testes

```bash
npm test             # 34 testes de DOM com jsdom
npm run check        # type check
npm run build        # check + build de produção
```

Os testes cobrem o que o type check não vê: a tela monta, a validação do
telefone recusa o que precisa, o rótulo de estado não acende "Falando" antes
do áudio sair, e o `<video>` nunca é recriado no meio da conversa.

A prova de ponta a ponta é do lado do servidor, em
`server/tests/e2e_web.py`: ela chama `/api/session` como o navegador chama,
sem chave, entra na sala, espera o vídeo do avatar e faz uma pergunta de
verdade.

## Deploy

```bash
cd server
export VPS_HOST=... VPS_PASSWORD=...
python deploy/web.py                      # build local, upload, nginx
python deploy/web.py --pular-build        # só sobe o dist que já existe
```

O build é local porque instalar Node no VPS que roda o agente de voz é pedir
para a produção competir por CPU com um bundler. O que viaja são quatro
arquivos estáticos.

No ar em **https://www.iara.ia.br**.

Pré-requisito: registro `A` do domínio apontando para o VPS. O DNS de
`iara.ia.br` está no Cloudflare, não no registro.br onde o domínio foi
comprado, e com **proxy desligado** (nuvem cinza), senão o desafio HTTP-01 do
certbot falha. Enquanto nenhum nome resolver, o passo sobe o site em HTTP e
deixa o certificado para depois.

O vhost atende mais de um nome, por `WEB_DOMAIN` e `WEB_DOMAIN_ALIASES` no
`.env` do VPS, e o certificado sai só para os nomes que de fato apontam para
lá. Isso existe porque o nome pretendido, `app.iara.ia.br`, ainda não foi
criado, e um único nome que não resolve derrubaria o pedido inteiro do
certbot.

## Variáveis

| | |
|---|---|
| `VITE_API_BASE` | base da API. Padrão `/api`, que é o que o nginx atende |
| `VITE_AVATAR_ENGINE` | `heygen`, `bithuman`, ou vazio para o padrão do servidor |

Nenhuma delas é segredo, e isso é proposital: tudo que entra no bundle é
público.

## O que fica diferente do aplicativo

| | app | web |
|---|---|---|
| quem é a pessoa | conta com email e senha | telefone |
| onde a identidade mora | banco PostgreSQL | `sessionStorage` da guia |
| autorização | código ligado à conta | código no link da empresa |
| áudio | toca sempre | o navegador pode bloquear até um toque |
| sair | fechar o app encerra | `pagehide` desconecta, senão o microfone fica aberto |

`sessionStorage` e não `localStorage` porque muita gente vai abrir a IARA num
computador compartilhado da empresa: fechar a aba apaga o telefone da pessoa
anterior.
