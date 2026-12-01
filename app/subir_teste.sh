#!/usr/bin/env bash
# Sobe (ou reinicia) a cópia em 127.0.0.1:3031, só leitura. Mata apenas o processo que escuta nessa porta.
# O estado do harness desta instância fica em pasta temporária própria: nunca divide a pasta com a ponte de produção.
cd "$(dirname "$0")"
PORTA="${1:-3031}"
PID=$(ss -ltnpH "sport = :$PORTA" | grep -o 'pid=[0-9]*' | cut -d= -f2 | head -1)
[ -n "$PID" ] && kill "$PID" && sleep 0.5
# rodada 8: o estado de modelos e de automações desta instância também fica em pasta temporária (nunca ~/.koema/modelos nem ~/.koema/fluxos)
KOEMA_MODELOS_DIR="${KOEMA_MODELOS_DIR:-/tmp/koema_harness_teste_$PORTA/modelos}" KOEMA_FLUXOS_DIR="${KOEMA_FLUXOS_DIR:-/tmp/koema_harness_teste_$PORTA/fluxos}" \
  KOEMA_HARNESS_DIR="${KOEMA_HARNESS_DIR:-/tmp/koema_harness_teste_$PORTA}" KOEMA_UI_PORT=$PORTA KOEMA_UI_SO_LEITURA=${SO_LEITURA:-1} KOEMA_UI_SEM_GPU=${SEM_GPU:-1} nohup node servidor/koema-ui.mjs > "servidor_$PORTA.log" 2>&1 &
sleep 1.2; cat "servidor_$PORTA.log"
