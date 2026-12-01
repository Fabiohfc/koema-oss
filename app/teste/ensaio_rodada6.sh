#!/usr/bin/env bash
# Ensaio da rodada 6, tudo de mentira e em pasta temporária: motor simulado por roteiro (3043), WhatsApp simulado (3044), ponte COM escrita (3045).
# Harness: estado e pasta-raiz de escrita DENTRO da pasta do ensaio (nunca ~/.koema/harness nem ~/Koema-area), kernel e quadro de mentira
# (nenhuma pendência nem proposta de memória real), prazo de aprovação de 25 s, janela da regra "Sempre" de 8 s e só 6 eventos
# literais no contexto (em vez de 24), para a compactação caber no teste.
# Terminal embutido: sessões com prefixo próprio (kapp-teste-) e pasta permitida = só a do ensaio.
# `subir` grava os PIDs em $E/pids; `parar` encerra exatamente esses PIDs. Não toca em 3000, 3030, 8091, 8095, 8096 nem no WhatsApp real.
# ENSAIO_SEM_RAIZ=1: sobe sem criar a pasta-raiz (a tela tem de explicar como liberar a escrita).
set -euo pipefail
cd "$(dirname "$0")/.."
E="${ENSAIO_DIR:-/tmp/koema_ensaio_r6}"
if [ "${1:-}" = "parar" ]; then
  for p in $(cat "$E/pids" 2>/dev/null); do [ "$(readlink "/proc/$p/cwd" 2>/dev/null)" = "$PWD" ] && kill "$p" && echo "encerrado $p"; done; rm -f "$E/pids"; exit 0
fi
mkdir -p "$E/inbox" "$E/dados" "$E/terminal"; : > "$E/pids"; echo -n "token-de-ensaio" > "$E/token"
[ "${ENSAIO_SEM_RAIZ:-0}" = 1 ] || mkdir -p "$E/Koema-area/atas"
# rodada 8: modelos (política e catálogo de MENTIRA, casados com o motor simulado) e fluxos ficam DENTRO da pasta do ensaio. Sem isto a ponte
# usa ~/.koema/modelos e ~/.koema/fluxos de verdade (aconteceu em 12/11/2026: este ensaio criou as duas pastas reais).
[ -f "$E/modelos/routing-policy.json" ] || { mkdir -p "$E/modelos"; node teste/modelos_ensaio.mjs "$E/modelos"; }
export KOEMA_MODELOS_DIR="$E/modelos/estado" KOEMA_MODELOS_POLITICA="$E/modelos/routing-policy.json" KOEMA_MODELOS_SEMENTE="$E/modelos/semente.json" KOEMA_FLUXOS_DIR="$E/fluxos"
SIM_PORTA=3043 nohup node teste/motor_simulado_r6.mjs > /dev/null 2>&1 & echo $! >> "$E/pids"
DAEMON_PORTA=3044 nohup node teste/daemon_simulado.mjs > /dev/null 2>&1 & echo $! >> "$E/pids"
KOEMA_UI_PORT=3045 KOEMA_UI_SO_LEITURA=0 KOEMA_UI_SEM_DECISAO=1 KOEMA_UI_DADOS="$E/dados" KOEMA_INBOX_DIR="$E/inbox" KOEMA_INBOX_PORTA=3044 KOEMA_INBOX_TOKEN="$E/token" \
  KOEMA_UI_MODELO_SIMULADO=1 KOEMA_LLM_URL=http://127.0.0.1:3043 KOEMA_HARNESS_RAIZ="$E/Koema-area" \
  KOEMA_HARNESS_ENSAIO='{"prazoAprovacaoMs":25000,"arrependimentoMs":8000,"contexto":{"cauda":6}}' KOEMA_UI_TERMINAL_PREFIXO=kapp-teste- KOEMA_UI_RAIZES_TERMINAL="$E/terminal" \
  nohup node servidor/koema-ui.mjs > "$E/ponte.log" 2>&1 & echo $! >> "$E/pids"
sleep 1.2; cat "$E/ponte.log"; echo "pids: $(tr '\n' ' ' < "$E/pids")"
