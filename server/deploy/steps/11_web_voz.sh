#!/usr/bin/env bash
# Publica a IARA so' de voz: site estatico proprio, vhost proprio, endereco
# proprio. Produto separado do avatar de video, que continua no 09_web.sh.
#
# O que os dois compartilham e' so' o servidor: o mesmo token server na 8099,
# o mesmo registro de codigos de acesso, o mesmo fluxo do n8n. Tudo o que e'
# do site e' separado, inclusive o snippet com a chave e a zona de rate
# limit, para que rodar um passo nunca mexa no site do outro.
#
# O ponto delicado e' o mesmo do 09: um site nao tem onde guardar segredo.
# Qualquer coisa que entre no bundle javascript e' publica. O navegador chama
# /api/session de mao vazia e quem poe o `x-api-key` e' o nginx, no caminho
# para 127.0.0.1. Por isso /api/session e' o UNICO caminho proxiado: mandar
# /api/ inteiro para o Python entregaria /token e /auth/ com a chave
# injetada, e qualquer visitante pularia o login do aplicativo.
#
# Pre-requisitos:
#   - registro A do dominio apontando para este VPS, com o proxy do
#     Cloudflare DESLIGADO enquanto o certificado nao sair
#   - /root/iara-voz.tar.gz com o conteudo de voice/dist (ver deploy/voz.py)
#   - TOKEN_SERVER_SHARED_SECRET no /var/www/pro-chatbot/.env
#   - o worker iara-voz no ar (10_agent_voz.sh). A prova no fim confere.
#
#     bash 11_web_voz.sh                    # usa VOICE_DOMAIN do .env
#     bash 11_web_voz.sh voice.iara.ia.br
set -euo pipefail

APP=/var/www/pro-chatbot
RAIZ=/var/www/iara-voz
PACOTE=/root/iara-voz.tar.gz

DOMAIN="${1:-$(grep -E '^VOICE_DOMAIN=' "$APP/.env" 2>/dev/null | cut -d= -f2 | tr -d ' \r' || true)}"
DOMAIN="${DOMAIN:-voice.iara.ia.br}"

# Nomes extras para o mesmo site, de VOICE_DOMAIN_ALIASES.
ALIASES="${VOICE_DOMAIN_ALIASES:-$(grep -E '^VOICE_DOMAIN_ALIASES=' "$APP/.env" 2>/dev/null | cut -d= -f2- | tr -d '\r' || true)}"
NOMES=$(printf '%s %s' "$DOMAIN" "${ALIASES//,/ }" \
    | tr ' ' '\n' | sed '/^$/d' | awk '!visto[$0]++' | tr '\n' ' ' | sed 's/ $//')

CHAVE=$(grep -E '^TOKEN_SERVER_SHARED_SECRET=' "$APP/.env" | cut -d= -f2- | tr -d ' \r')
[ -n "$CHAVE" ] || { echo "TOKEN_SERVER_SHARED_SECRET ausente em $APP/.env"; exit 1; }

echo "=== dominios: $NOMES ==="
MEU_IP=$(curl -s --max-time 10 https://api.ipify.org || true)
echo "ip deste VPS: ${MEU_IP:-?}"

# Um -d por nome que aponta para ca' de verdade. A filtragem e' antes, e nao
# depois, porque um unico nome que nao resolve derruba o pedido INTEIRO do
# certbot e leva os nomes bons junto.
#
# Atencao ao Cloudflare: com a nuvem laranja o nome resolve para um IP DELES,
# nao para este VPS, e o teste abaixo vai dizer "fora". Esta' certo. Enquanto
# o proxy estiver ligado o desafio HTTP-01 nao chega aqui e o certificado nao
# sai. Desligue a nuvem, rode este passo, e ligue de novo depois se quiser.
CERT_D=()
PRINCIPAL=""
for n in $NOMES; do
    ip=$(getent ahostsv4 "$n" | awk 'NR==1{print $1}' || true)
    if [ -n "$MEU_IP" ] && [ "$ip" = "$MEU_IP" ]; then
        echo "  $n -> $ip   aponta para ca'"
        CERT_D+=(-d "$n")
        [ -n "$PRINCIPAL" ] || PRINCIPAL="$n"
    else
        echo "  $n -> ${ip:-nenhum registro A}   fora, fica sem certificado"
    fi
done

TLS=1
if [ ${#CERT_D[@]} -eq 0 ]; then
    echo "AVISO: nenhum dos nomes aponta para este VPS. O site sobe em HTTP e o"
    echo "       certificado fica para depois. Confira se o proxy do Cloudflare"
    echo "       esta desligado e rode este passo de novo; ele percebe sozinho."
    TLS=0
fi
[ "${SEM_TLS:-0}" = "1" ] && TLS=0

echo
echo "=== arquivos do site ==="
[ -f "$PACOTE" ] || { echo "falta $PACOTE; rode deploy/voz.py"; exit 1; }
# Diretorio novo e troca no fim: assim ninguem pega o site meio atualizado,
# com o index novo pedindo um bundle que ainda nao chegou.
NOVO=$(mktemp -d /var/www/.iara-voz-XXXX)
tar -xzf "$PACOTE" -C "$NOVO"
[ -f "$NOVO/index.html" ] || { echo "o pacote nao tem index.html na raiz"; rm -rf "$NOVO"; exit 1; }
chown -R www-data:www-data "$NOVO"
chmod -R a+rX "$NOVO"
if [ -d "$RAIZ" ]; then
    ANTIGO=$(mktemp -d /var/www/.iara-voz-old-XXXX)
    mv "$RAIZ" "$ANTIGO/raiz"
    mv "$NOVO" "$RAIZ"
    rm -rf "$ANTIGO"
else
    mv "$NOVO" "$RAIZ"
fi
echo "publicado em $RAIZ ($(find "$RAIZ" -type f | wc -l) arquivos)"

echo
echo "=== zona de rate limit (contexto http) ==="
# Zona propria, e nao a do site de video. Duas razoes: um visitante de um
# site nao deve gastar a cota do outro, e assim este passo nao depende de o
# 09_web.sh ter rodado antes.
Z=/etc/nginx/conf.d/iara_voz_ratelimit.conf
echo 'limit_req_zone $binary_remote_addr zone=iara_voz:10m rate=20r/m;' > "$Z"
echo "escrita"

echo
echo "=== chave injetada (snippet separado) ==="
# Arquivo proprio, modo 600: o certbot reescreve o vhost quando emite o
# certificado, e assim ele nunca mexe no arquivo que tem o segredo.
install -d -m 755 /etc/nginx/snippets
umask 077
cat > /etc/nginx/snippets/iara-voz-key.conf <<SNIP
proxy_set_header x-api-key "$CHAVE";
SNIP
chmod 600 /etc/nginx/snippets/iara-voz-key.conf
umask 022
echo "/etc/nginx/snippets/iara-voz-key.conf ($(stat -c '%a' /etc/nginx/snippets/iara-voz-key.conf))"

echo
echo "=== cabecalhos de seguranca (snippet separado) ==="
# Em arquivo proprio por um detalhe do nginx que ja' custou caro no site de
# video: `add_header` NAO e' herdado por uma location que tem add_header
# proprio. O vhost declarava os tres no server e punha um Cache-Control em
# `location = /index.html`; resultado, a pagina HTML, que e' justamente a que
# pede microfone, ia para o navegador sem X-Frame-Options nenhum. Por isso o
# include se repete em cada location que sobrescreve.
cat > /etc/nginx/snippets/iara-voz-seguranca.conf <<'SEG'
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header X-Content-Type-Options "nosniff" always;
# Sem enquadrar o site em iframe de terceiro: microfone de uma pagina
# enquadrada e' um prato cheio para clickjacking.
add_header X-Frame-Options "SAMEORIGIN" always;
SEG
chmod 644 /etc/nginx/snippets/iara-voz-seguranca.conf
echo "escrito"

echo
echo "=== vhost nginx ==="
cat > "/etc/nginx/sites-available/$DOMAIN" <<NGINX
server {
    listen 80;
    listen [::]:80;
    server_name $NOMES;

    root $RAIZ;
    index index.html;

    # getUserMedia so' funciona em contexto seguro. O certbot poe o redirect
    # 80->443 logo abaixo.
    include snippets/iara-voz-seguranca.conf;

    # A unica rota de API publicada, e so' no metodo que ela aceita.
    location = /api/session {
        limit_except POST { deny all; }
        limit_req zone=iara_voz burst=5 nodelay;

        # A chave vive aqui, nunca no navegador.
        include snippets/iara-voz-key.conf;

        proxy_pass http://127.0.0.1:8099/web/session;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        # O freio do Python le o primeiro endereco desta lista.
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_read_timeout 30s;
    }

    # Qualquer outra coisa em /api/ nao existe. Explicito de proposito.
    location /api/ {
        return 404;
    }

    # Os arquivos de /assets/ tem o hash do conteudo no nome, entao podem ser
    # guardados para sempre. E' isso que faz a segunda visita abrir na hora.
    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
        include snippets/iara-voz-seguranca.conf;
        try_files \$uri =404;
    }

    # O index NAO pode ser guardado: e' ele que aponta para o bundle novo
    # depois de cada deploy.
    location = /index.html {
        add_header Cache-Control "no-cache";
        include snippets/iara-voz-seguranca.conf;
    }

    location / {
        try_files \$uri \$uri/ /index.html;
    }
}
NGINX
ln -sf "/etc/nginx/sites-available/$DOMAIN" "/etc/nginx/sites-enabled/$DOMAIN"
nginx -t
systemctl reload nginx
echo "vhost ativo para: $NOMES"

if [ "$TLS" = "1" ]; then
    echo
    echo "=== certificado (Let's Encrypt) ==="
    # Linhagem propria, separada da do site de video. Os dois sites tem
    # ciclos de vida diferentes e um nome que para de resolver num deles nao
    # pode derrubar a renovacao do outro.
    certbot --nginx "${CERT_D[@]}" --cert-name "$DOMAIN" --expand \
        --non-interactive --agree-tos --redirect \
        --register-unsafely-without-email
    systemctl reload nginx
    BASE="https://$PRINCIPAL"
    RESOLVE=()
else
    echo
    echo "=== sem certificado por ora; provando por HTTP em 127.0.0.1 ==="
    BASE="http://$DOMAIN"
    # --resolve faz o curl mandar o Host certo sem depender do DNS, que e'
    # exatamente o que falta. Assim o vhost e' exercitado de verdade.
    RESOLVE=(--resolve "$DOMAIN:80:127.0.0.1")
fi

echo
echo "=== prova ==="
sleep 2
echo "-- a pagina responde?"
curl -s "${RESOLVE[@]}" -o /dev/null -w 'index: %{http_code}\n' --max-time 15 "$BASE/" || true

echo "-- os cabecalhos de seguranca chegam na pagina?"
FALTAM=""
CAB=$(curl -s "${RESOLVE[@]}" -I --max-time 15 "$BASE/index.html" || true)
for h in X-Frame-Options X-Content-Type-Options Referrer-Policy; do
    echo "$CAB" | grep -qi "^$h:" || FALTAM="$FALTAM $h"
done
if [ -n "$FALTAM" ]; then
    echo "FALTANDO:$FALTAM"
else
    echo "os tres presentes"
fi

echo "-- o bundle do index existe?"
BUNDLE=$(grep -o '/assets/[A-Za-z0-9._-]*\.js' "$RAIZ/index.html" | head -1)
curl -s "${RESOLVE[@]}" -o /dev/null -w "bundle $BUNDLE: %{http_code}\n" --max-time 15 "$BASE$BUNDLE" || true

echo "-- e o pacote certo?"
# Guarda contra o erro mais facil de cometer aqui: subir o pacote do site de
# VIDEO neste endereco. Os dois tem index.html e assets/, entao tudo
# pareceria bem e a conversa sairia pelo preco do avatar caro, calada.
#
# A conferencia e' pelo <title>, e nao pelo texto dos botoes: o index.html de
# um build Vite e' so' a casca, e todo texto de tela vive dentro do bundle
# javascript. O titulo e' a unica coisa que diferencia os dois na casca.
if grep -qi '<title>IARA por voz</title>' "$RAIZ/index.html"; then
    echo "ok, e o pacote de voz"
else
    echo "ERRO: o index.html publicado nao tem o titulo do site de voz."
    echo "      Provavelmente e' o pacote do site de VIDEO. Rode deploy/voz.py."
fi

echo "-- o proxy recusa GET?"
curl -s "${RESOLVE[@]}" -o /dev/null -w 'GET /api/session: %{http_code} (esperado 403)\n' --max-time 15 "$BASE/api/session" || true

echo "-- rota de API que nao existe"
curl -s "${RESOLVE[@]}" -o /dev/null -w 'GET /api/token: %{http_code} (esperado 404)\n' --max-time 15 "$BASE/api/token" || true

echo "-- o POST chega ao Python? (telefone curto deve dar 422, provando que passou pela chave)"
curl -s "${RESOLVE[@]}" --max-time 20 -X POST "$BASE/api/session" \
    -H 'content-type: application/json' -d '{"telefone":"1"}' || true
echo

echo
echo "=== o worker de voz esta no ar? ==="
# Esta e' a checagem que vale dinheiro. Sem o iara-voz registrado, o token
# server despacha o pedido de voz para o worker padrao: a conversa acontece
# com avatar de video, cobra o preco do caro, e NAO aparece erro nenhum na
# tela. Falha silenciosa e cara.
if systemctl is-active --quiet iara-agent-voz; then
    echo "iara-agent-voz: ativo"
    if grep -qE '^AGENT_NAME_VOZ=' "$APP/.env"; then
        echo "AGENT_NAME_VOZ no .env: $(grep -E '^AGENT_NAME_VOZ=' "$APP/.env" | cut -d= -f2-)"
    else
        echo "ATENCAO: AGENT_NAME_VOZ ausente do .env. Sem ele o token server"
        echo "         manda a conversa de voz para o worker com avatar de video."
    fi
else
    echo "ATENCAO: iara-agent-voz NAO esta ativo."
    echo "         Enquanto nao estiver, toda conversa aberta neste site vai"
    echo "         acontecer com avatar de video e custar o preco do caro,"
    echo "         sem nada na tela denunciar. Rode: bash 10_agent_voz.sh"
fi

echo
echo "Se o POST acima devolveu 401, a chave injetada nao casa com o .env."
echo "Se devolveu 422 pedindo o DDD, o caminho inteiro esta de pe."
