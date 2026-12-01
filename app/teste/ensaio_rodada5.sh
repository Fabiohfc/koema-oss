#!/usr/bin/env bash
# Ensaio da rodada 5, tudo de mentira e em pasta temporária: motor simulado (3033), WhatsApp simulado (3034), ponte COM escrita (3035)
# gravando sessões, anexos e estado da caixa de entrada na pasta temporária, com decisão desligada e troca de modelo simulada.
# `subir` grava os PIDs em $E/pids; `parar` encerra exatamente esses PIDs. Não toca em 3000, 3030, 8091, 8095, 8096 nem no WhatsApp real.
set -euo pipefail
cd "$(dirname "$0")/.."
E="${ENSAIO_DIR:-/tmp/koema_ensaio_r5}"
if [ "${1:-}" = "parar" ]; then
  for p in $(cat "$E/pids" 2>/dev/null); do [ "$(readlink "/proc/$p/cwd" 2>/dev/null)" = "$PWD" ] && kill "$p" && echo "encerrado $p"; done; rm -f "$E/pids"; exit 0
fi
mkdir -p "$E/inbox" "$E/dados"; : > "$E/pids"; echo -n "token-de-ensaio" > "$E/token"
# rodada 8: modelos (política e catálogo de MENTIRA, casados com o motor simulado) e fluxos ficam DENTRO da pasta do ensaio. Sem isto a ponte
# usa ~/.koema/modelos e ~/.koema/fluxos de verdade (aconteceu em 12/11/2026: este ensaio criou as duas pastas reais).
[ -f "$E/modelos/routing-policy.json" ] || { mkdir -p "$E/modelos"; node teste/modelos_ensaio.mjs "$E/modelos"; }
export KOEMA_MODELOS_DIR="$E/modelos/estado" KOEMA_MODELOS_POLITICA="$E/modelos/routing-policy.json" KOEMA_MODELOS_SEMENTE="$E/modelos/semente.json" KOEMA_FLUXOS_DIR="$E/fluxos"
SIM_PORTA=3033 SIM_CARGA_MS=6000 nohup node teste/motor_simulado.mjs > /dev/null 2>&1 & echo $! >> "$E/pids"
DAEMON_PORTA=3034 DAEMON_ATRASO_MS="${DAEMON_ATRASO_MS:-0}" nohup node teste/daemon_simulado.mjs > /dev/null 2>&1 & echo $! >> "$E/pids"
KOEMA_UI_PORT=3035 KOEMA_UI_SO_LEITURA=0 KOEMA_UI_SEM_DECISAO=1 KOEMA_UI_DADOS="$E/dados" KOEMA_INBOX_DIR="$E/inbox" KOEMA_INBOX_PORTA=3034 KOEMA_INBOX_TOKEN="$E/token" \
  KOEMA_UI_MODELO_SIMULADO=1 KOEMA_LLM_URL=http://127.0.0.1:3033 nohup node servidor/koema-ui.mjs > "$E/ponte.log" 2>&1 & echo $! >> "$E/pids"
sleep 1.2; cat "$E/ponte.log"; echo "pids: $(tr '\n' ' ' < "$E/pids")"
