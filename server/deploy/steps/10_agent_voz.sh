#!/usr/bin/env bash
# Sobe o worker do modo so' de voz, lado a lado com os de video.
#
# Por que e' um worker e nao um `if`: o motor de avatar e' configuracao do
# processo, nao do pedido. Quem escolhe e' o token server, escolhendo para
# qual worker despachar. Este arquivo so' repete, para o terceiro motor, o
# que o 08 fez para o segundo:
#   iara             AVATAR_ENGINE=heygen    (LiveAvatar, o padrao)
#   iara-bithuman    AVATAR_ENGINE=bithuman
#   iara-voz         AVATAR_ENGINE=voz       (sem imagem, so' a voz)
#
# O .env NAO muda: o servico sobrescreve so' as tres variaveis que importam,
# entao o worker de producao continua exatamente como esta.
#
# Diferente do 08, aqui nao ha nada de fornecedor para conferir. O modo de voz
# nao tem chave, nao tem id de avatar e nao tem plugin: ele e' a ausencia de
# avatar. O que ele precisa e' o que todo worker precisa, e isso ja esta no
# .env conferido pelo 06.
#
# Para desligar:
#   systemctl disable --now iara-agent-voz
set -euo pipefail

APP=/var/www/pro-chatbot
cd "$APP"

[ -f .env ] || { echo "faltou $APP/.env"; exit 1; }

# O cerebro e a voz sao o que o modo de voz consome. Sem avatar, estes dois
# deixam de ter plano B: se faltar um, a conversa nao existe.
echo "=== conferindo o que o modo de voz precisa ==="
for v in N8N_WEBHOOK_URL ELEVENLABS_API_KEY ELEVENLABS_VOICE_ID DEEPGRAM_API_KEY; do
    val="$(grep -E "^$v=" .env | head -1 | cut -d= -f2- | tr -d '\r' || true)"
    if [ -z "$val" ]; then echo "faltou $v no .env"; exit 1; fi
    echo "  $v ok"
done

# Porta propria para o endpoint de saude. 8100 e' do worker de producao e 8101
# e' do bitHuman; duas iguais derrubam o segundo com "address in use".
PORTA=8102

echo
echo "=== servico ==="
cat > /etc/systemd/system/iara-agent-voz.service <<UNIT
[Unit]
Description=IARA - worker do modo so' de voz, sem avatar de video
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=$APP
EnvironmentFile=$APP/.env
# As tres variaveis vao na linha de comando, e NAO em Environment=. No systemd
# o EnvironmentFile sobrescreve o Environment, nao o contrario: com
# Environment= este worker herdaria AGENT_HTTP_PORT=8100 do .env, bateria de
# frente com o de producao e morreria em laco. Na linha de comando sempre vence.
ExecStart=/usr/bin/env AVATAR_ENGINE=voz AGENT_NAME=iara-voz AGENT_HTTP_PORT=$PORTA $APP/.venv/bin/python -m agent.agent start
Restart=always
RestartSec=5
TimeoutStopSec=60

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable iara-agent-voz >/dev/null
systemctl restart iara-agent-voz
sleep 14

echo
echo "=== estado dos workers ==="
for s in iara-agent iara-agent-bithuman iara-agent-voz; do
    printf "  %-24s %s\n" "$s" "$(systemctl is-active $s 2>/dev/null || echo inactive)"
done

echo
echo "=== portas de saude ==="
ss -tlnp | grep -E ":(8100|8101|$PORTA) " || echo "AVISO: alguma porta nao esta escutando"

echo
echo "=== registrou no LiveKit com o nome certo? ==="
# Sem este nome o token server despacha para o vazio e a pessoa fica numa sala
# sozinha, olhando o circulo girar.
nome=$(journalctl -u iara-agent-voz --since "2 min ago" --no-pager -o cat \
    | grep -oE '"agent_name": "[a-z-]+"' | tail -1)
printf "  iara-agent-voz           %s\n" "${nome:-nao registrou ainda}"

echo
echo "=== o motor certo subiu? ==="
journalctl -u iara-agent-voz --since "2 min ago" --no-pager -o cat \
    | grep -E "engine=voz|so' de voz" | tail -3 \
    || echo "AVISO: nenhuma linha confirmando o motor de voz"
