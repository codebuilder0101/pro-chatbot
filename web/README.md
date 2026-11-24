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
npm test             # testes de DOM com jsdom
npm run check        # type check
npm run build        # check + build de produção
```

> **Atenção, armadilha de ambiente.** Em 24/11/2026, nesta máquina, `npm test`
> não roda: o `package.json` pede `vitest@^5`, e o registro serve o `vitest`
> 5.x mas **não** serve o `@vitest/runner` 5.x, que ele precisa. A última
> versão publicada do runner é a 4.1.11. O sintoma engana: o erro é
> `Cannot read properties of undefined (reading 'config')` na linha do
> `describe`, que parece defeito no teste. Não é. `npm ci` reproduz, porque o
> problema está no que o lockfile pede.
>
> Importar só `it` e `expect` funciona; `describe`, `beforeEach` e `vi` são os
> que vêm do runner ausente. Para confirmar em um minuto, em vez de repetir a
> investigação:
>
> ```bash
> npm view @vitest/runner version      # 4.1.11 => o pin ^5 não é instalável
> ```
>
> A saída é baixar o `vitest` para `^4`, e isso mexe no lockfile. Não fiz por
> ser decisão de dependência, não de código. Enquanto isso, o que garante o
> cliente web é `npm run check` mais `npm run build`, e a prova de
> comportamento é `server/tests/e2e_web.py`, do lado do servidor.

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

## Modo só de voz, e o subdomínio

A mesma página serve os dois modos. Não existe segundo aplicativo e não existe
segundo build.

| endereço | o que a pessoa vê |
|---|---|
| `www.iara.ia.br` | dois botões: conversar com vídeo, ou só por voz |
| `voice.iara.ia.br` | um botão. Nenhuma menção a vídeo |

Quem decide é `VOZ_FIXA`, em `src/config.ts`, lido do `location.hostname` em
tempo de execução. Por isso um build só atende os dois endereços.

**Isso decide apenas o que a tela oferece.** O motor de verdade é escolhido
pelo servidor, no instante em que ele reserva os minutos: senão bastaria
editar o que roda no navegador para gastar crédito de voz abrindo vídeo.

Dois sites separados foram considerados e recusados. Todo conserto do cliente
web passaria a ser feito duas vezes, e a escolha entre vídeo e voz na mesma
tela, que o cliente pediu, deixaria de ser possível.

Para habilitar:

1. No Cloudflare, registro `A` de `voice` apontando para o VPS, **nuvem
   cinza**.
2. No `.env` do VPS, acrescentar `voice.iara.ia.br` em `WEB_DOMAIN_ALIASES`.
3. `bash deploy/steps/09_web.sh` — o certbot expande o certificado existente.
4. `bash deploy/steps/10_agent_voz.sh` — sobe o worker `iara-voz`. **Sem ele o
   pedido de voz cai no worker padrão e a conversa acontece com avatar de
   vídeo, cobrando o preço do caro, sem erro na tela.**

## Variáveis

| | |
|---|---|
| `VITE_API_BASE` | base da API. Padrão `/api`, que é o que o nginx atende |
| `VITE_AVATAR_ENGINE` | `heygen`, `bithuman`, ou vazio para o padrão do servidor |
| `VITE_MODO_VOZ` | `1` trava o build no modo só de voz. Só para desenvolvimento: em produção quem decide é o hostname |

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
