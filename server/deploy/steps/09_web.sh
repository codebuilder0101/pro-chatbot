#!/usr/bin/env bash
# Publica a IARA web: arquivos estaticos no nginx, mais um unico proxy de API.
#
# O ponto delicado deste passo e a chave do token server.
#
# Um site nao tem onde guardar segredo: qualquer coisa que entre no bundle
# javascript e publica, com ou sem minificacao. Entao o navegador NAO manda a
# chave. Ele chama /api/session sem cabecalho nenhum, e e o nginx que poe o
# `x-api-key` no caminho para 127.0.0.1. A chave nunca sai do servidor.
#
# Consequencia que precisa estar dita: quem controla o acesso na web e o
# codigo da empresa, nao a chave. Por isso /api/session e o UNICO caminho
# proxiado. Mandar /api/ inteiro para o Python entregaria /token e /auth/ com
# a chave injetada, e ai qualquer visitante pularia o login do aplicativo.
#
# Pre-requisitos:
#   - registro A do dominio apontando para este VPS
#   - /root/iara-web.tar.gz com o conteudo de web/dist (ver deploy/web.py)
#   - TOKEN_SERVER_SHARED_SECRET no /var/www/pro-chatbot/.env
#
#     bash 09_web.sh                    # usa WEB_DOMAIN do .env, ou app.iara.ia.br
#     bash 09_web.sh app.iara.ia.br
#
# WEB_DOMAIN_ALIASES no .env acrescenta outros nomes para o mesmo site, por
# espaco ou virgula. O certificado sai so' para os que apontam para ca'.
set -euo pipefail

APP=/var/www/pro-chatbot
RAIZ=/var/www/iara-web
PACOTE=/root/iara-web.tar.gz

DOMAIN="${1:-$(grep -E '^WEB_DOMAIN=' "$APP/.env" 2>/dev/null | cut -d= -f2 | tr -d ' \r' || true)}"
DOMAIN="${DOMAIN:-app.iara.ia.br}"

# Nomes extras que levam ao mesmo site, de WEB_DOMAIN_ALIASES.
#
# Existem porque quem vende o dominio nem sempre e' quem manda nele: o
# iara.ia.br esta' delegado ao Cloudflare, e um registro criado no painel do
# registro.br nao tem efeito nenhum. A lista deixa o site atender o nome que
# ja' resolve hoje e o nome pretendido no dia em que ele existir, com um
# vhost so' e sem segundo certificado.
ALIASES="${WEB_DOMAIN_ALIASES:-$(grep -E '^WEB_DOMAIN_ALIASES=' "$APP/.env" 2>/dev/null | cut -d= -f2- | tr -d '\r' || true)}"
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

# O certbot so' e' chamado quando o DNS ja' aponta para ca'. Sem isso o
# desafio HTTP-01 falha, e uma sequencia de falhas queima a cota do Let's
# Encrypt para este dominio por uma hora. Pular e' melhor: tudo o mais do
# passo roda, da' para provar o caminho inteiro por HTTP em 127.0.0.1, e o
# certificado sai depois com uma linha so'.
TLS=1
if [ ${#CERT_D[@]} -eq 0 ]; then
    echo "AVISO: nenhum dos nomes aponta para este VPS. O site sobe em HTTP e o"
    echo "       certificado fica para depois. Crie o registro A e rode este"
    echo "       passo de novo; ele percebe sozinho."
    TLS=0
fi
[ "${SEM_TLS:-0}" = "1" ] && TLS=0

echo
echo "=== arquivos do site ==="
[ -f "$PACOTE" ] || { echo "falta $PACOTE; rode deploy/web.py"; exit 1; }
# Diretorio novo e troca no fim: assim ninguem pega o site meio atualizado,
# com o index novo pedindo um bundle que ainda nao chegou.
NOVO=$(mktemp -d /var/www/.iara-web-XXXX)
tar -xzf "$PACOTE" -C "$NOVO"
[ -f "$NOVO/index.html" ] || { echo "o pacote nao tem index.html na raiz"; rm -rf "$NOVO"; exit 1; }
chown -R www-data:www-data "$NOVO"
chmod -R a+rX "$NOVO"
if [ -d "$RAIZ" ]; then
    ANTIGO=$(mktemp -d /var/www/.iara-web-old-XXXX)
    mv "$RAIZ" "$ANTIGO/raiz"
    mv "$NOVO" "$RAIZ"
    rm -rf "$ANTIGO"
else
    mv "$NOVO" "$RAIZ"
fi
echo "publicado em $RAIZ ($(find "$RAIZ" -type f | wc -l) arquivos)"

echo
echo "=== zona de rate limit da web (contexto http) ==="
Z=/etc/nginx/conf.d/iara_web_ratelimit.conf
# Segunda tranca, na frente do freio em memoria do Python. Este vale por IP e
# sobrevive a reinicio do uvicorn; o do Python vale por telefone. Os dois
# pegam coisas diferentes.
echo 'limit_req_zone $binary_remote_addr zone=iara_web:10m rate=20r/m;' > "$Z"
echo "escrita"

echo
echo "=== chave injetada (snippet separado) ==="
# Arquivo proprio, modo 600: o certbot reescreve o vhost quando emite o
# certificado, e assim ele nunca mexe no arquivo que tem o segredo.
install -d -m 755 /etc/nginx/snippets
umask 077
cat > /etc/nginx/snippets/iara-web-key.conf <<SNIP
proxy_set_header x-api-key "$CHAVE";
SNIP
chmod 600 /etc/nginx/snippets/iara-web-key.conf
umask 022
echo "/etc/nginx/snippets/iara-web-key.conf ($(stat -c '%a' /etc/nginx/snippets/iara-web-key.conf))"

echo
echo "=== cabecalhos de seguranca (snippet separado) ==="
# Em arquivo proprio por um detalhe do nginx que ja' custou caro aqui:
# `add_header` NAO e' herdado por uma location que tem add_header proprio. O
# vhost declarava os tres no server e punha um Cache-Control em
# `location = /index.html`; resultado, a pagina HTML, que e' justamente a que
# pede microfone, ia para o navegador sem X-Frame-Options nenhum. Medido em
# 02/11/2026 com curl -I: nenhum dos tres chegava. Com o include repetido em
# cada location que sobrescreve, a origem continua sendo uma so'.
cat > /etc/nginx/snippets/iara-web-seguranca.conf <<'SEG'
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header X-Content-Type-Options "nosniff" always;
# Sem enquadrar o site em iframe de terceiro: camera e microfone de uma
# pagina enquadrada sao um prato cheio para clickjacking.
add_header X-Frame-Options "SAMEORIGIN" always;
SEG
chmod 644 /etc/nginx/snippets/iara-web-seguranca.conf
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

    # getUserMedia e WebRTC so funcionam em contexto seguro. O certbot poe o
    # redirect 80->443 logo abaixo.
    #
    # O include se repete em toda location que tenha add_header proprio,
    # porque nginx troca a lista inteira em vez de somar.
    include snippets/iara-web-seguranca.conf;

    # A unica rota de API publicada, e so' no metodo que ela aceita.
    location = /api/session {
        limit_except POST { deny all; }
        limit_req zone=iara_web burst=5 nodelay;

        # A chave vive aqui, nunca no navegador.
        include snippets/iara-web-key.conf;

        proxy_pass http://127.0.0.1:8099/web/session;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        # O freio do Python le o primeiro endereco desta lista.
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_read_timeout 30s;
    }

    # Qualquer outra coisa em /api/ nao existe. Explicito de proposito: ver o
    # comentario no topo deste arquivo.
    location /api/ {
        return 404;
    }

    # Os arquivos de /assets/ tem o hash do conteudo no nome, entao podem ser
    # guardados para sempre. E isso que faz a segunda visita abrir na hora.
    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
        include snippets/iara-web-seguranca.conf;
        try_files \$uri =404;
    }

    # O index NAO pode ser guardado: e ele que aponta para o bundle novo
    # depois de cada deploy.
    location = /index.html {
        add_header Cache-Control "no-cache";
        include snippets/iara-web-seguranca.conf;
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
    # --cert-name fixo no nome pretendido, mesmo quando ele ainda nao esta' no
    # certificado: e' o rotulo da linhagem. Assim, no dia em que o registro A
    # aparecer, --expand acrescenta o nome ao MESMO certificado em vez de abrir
    # uma segunda linhagem e deixar duas renovacoes correndo soltas.
    certbot --nginx "${CERT_D[@]}" --cert-name "$DOMAIN" --expand \
        --non-interactive --agree-tos --redirect \
        --register-unsafely-without-email
    systemctl reload nginx
    # A prova vai no nome que esta' no certificado, nao no pretendido: pedir
    # https num nome de fora daria erro de certificado e nao de configuracao.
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
# Conferido na pagina HTML, e nao na raiz do dominio, porque e' ela que pede
# microfone e era exatamente ela que perdia os cabecalhos.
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
echo "-- o proxy recusa GET?"
curl -s "${RESOLVE[@]}" -o /dev/null -w 'GET /api/session: %{http_code} (esperado 403)\n' --max-time 15 "$BASE/api/session" || true
echo "-- rota de API que nao existe"
curl -s "${RESOLVE[@]}" -o /dev/null -w 'GET /api/token: %{http_code} (esperado 404)\n' --max-time 15 "$BASE/api/token" || true
echo "-- o POST chega ao Python? (telefone curto deve dar 422, provando que passou pela chave)"
curl -s "${RESOLVE[@]}" --max-time 20 -X POST "$BASE/api/session" \
    -H 'content-type: application/json' -d '{"telefone":"1"}' || true
echo
echo
echo "Se o POST acima devolveu 401, a chave injetada nao casa com o .env."
echo "Se devolveu 422 pedindo o DDD, o caminho inteiro esta de pe."
