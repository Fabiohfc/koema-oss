#!/usr/bin/env bash
# Ensaio da rodada 7, tudo de mentira e em pasta temporária: motor simulado (3043), WhatsApp simulado (3044), ponte COM escrita (3045)
# e uma segunda ponte SÓ LEITURA (3047) para provar que a conversa responde perguntas de leitura em instância de verificação.
# Igual ao ensaio da rodada 6 no resto (harness, pasta-raiz e terminal dentro da pasta do ensaio; kernel e quadro de mentira).
# Modelos: política do roteador e catálogo de MENTIRA dentro da pasta do ensaio (teste/modelos_ensaio.mjs), casados com o motor simulado;
# o arquivo vivo (~/Downloads/koema-local-models/routing-policy.json) e ~/.koema/modelos não são tocados.
# Automações: a pasta dos fluxos fica dentro da pasta do ensaio (KOEMA_FLUXOS_DIR); nenhum fluxo real é criado.
# `subir` grava os PIDs em $E/pids; `parar` encerra exatamente esses PIDs. Não toca em 3000, 3030, 8091, 8092, 8095, 8096 nem no WhatsApp real.
set -euo pipefail
cd "$(dirname "$0")/.."
E="${ENSAIO_DIR:-/tmp/koema_ensaio_r7}"
P0="${ENSAIO_PORTA:-3043}" # motor = P0, WhatsApp simulado = P0+1, ponte = P0+2, ponte só leitura = P0+4 (outro ensaio ao mesmo tempo usa outra base)
if [ "${1:-}" = "parar" ]; then
  for p in $(cat "$E/pids" 2>/dev/null); do [ "$(readlink "/proc/$p/cwd" 2>/dev/null)" = "$PWD" ] && kill "$p" && echo "encerrado $p"; done; rm -f "$E/pids"; exit 0
fi
mkdir -p "$E/inbox" "$E/dados" "$E/terminal" "$E/Koema-area/atas" "$E/modelos" "$E/fluxos"; : > "$E/pids"; echo -n "token-de-ensaio" > "$E/token"
[ -f "$E/modelos/routing-policy.json" ] || node teste/modelos_ensaio.mjs "$E/modelos"
SIM_PORTA=$P0 SIM_EXTRA=simulado-rapido nohup node teste/motor_simulado_r6.mjs > /dev/null 2>&1 & echo $! >> "$E/pids"
DAEMON_PORTA=$((P0+1)) nohup node teste/daemon_simulado.mjs > /dev/null 2>&1 & echo $! >> "$E/pids"
COMUM=(KOEMA_UI_MODELO_SIMULADO=1 KOEMA_LLM_URL=http://127.0.0.1:$P0 KOEMA_INBOX_PORTA=$((P0+1)) KOEMA_INBOX_TOKEN="$E/token" KOEMA_INBOX_DIR="$E/inbox"
  KOEMA_MODELOS_DIR="$E/modelos/estado" KOEMA_MODELOS_POLITICA="$E/modelos/routing-policy.json" KOEMA_MODELOS_SEMENTE="$E/modelos/semente.json" KOEMA_FLUXOS_DIR="$E/fluxos")
env "${COMUM[@]}" KOEMA_UI_PORT=$((P0+2)) KOEMA_UI_SO_LEITURA=0 KOEMA_UI_SEM_DECISAO=1 KOEMA_UI_DADOS="$E/dados" KOEMA_HARNESS_RAIZ="$E/Koema-area" \
  KOEMA_HARNESS_ENSAIO="${ENSAIO_HARNESS:-{\"prazoAprovacaoMs\":25000,\"arrependimentoMs\":8000,\"contexto\":{\"cauda\":6\}\}}" KOEMA_UI_TERMINAL_PREFIXO=kapp-teste- KOEMA_UI_RAIZES_TERMINAL="$E/terminal" \
  nohup node servidor/koema-ui.mjs > "$E/ponte.log" 2>&1 & echo $! >> "$E/pids"
env "${COMUM[@]}" KOEMA_UI_PORT=$((P0+4)) KOEMA_UI_SO_LEITURA=1 KOEMA_HARNESS_DIR="$E/harness_so_leitura" KOEMA_UI_DADOS="$E/dados_so_leitura" \
  nohup node servidor/koema-ui.mjs > "$E/ponte_leitura.log" 2>&1 & echo $! >> "$E/pids"
sleep 1.5; cat "$E/ponte.log" "$E/ponte_leitura.log"; echo "pids: $(tr '\n' ' ' < "$E/pids")"
