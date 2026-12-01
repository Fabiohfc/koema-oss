#!/usr/bin/env bash
# Prévia da onda de tela 1: uma ponte de ensaio em 127.0.0.1:3072 servindo uma CÓPIA do build web, com dado SINTÉTICO de demonstração.
# Nada de quem roda entra: dados, memória, quadro, decisões, eventos, casa, contas e tmux ficam em /tmp/koema_previa. Motor de conversa
# SIMULADO (3075). Nunca toca em 3000, 3030, 8091 nem na instalação. Roda numa sessão tmux própria, `koema-previa`, num servidor tmux
# SEPARADO (soquete /tmp/koema_previa/tx/soquete); os terminais abertos pela prévia ficam em outro (…/txa).
#   teste/previa_tela1.sh subir [pasta-do-build]   (padrão: dist-web do projeto; a pasta é COPIADA, a prévia não segue o build vivo)
#   teste/previa_tela1.sh derrubar | estado
set -euo pipefail
cd "$(dirname "$0")/.."
P=${KOEMA_PREVIA_DIR:-/tmp/koema_previa}; PORTA=3072; MOTOR=3075
# O tmux é chamado SEMPRE pelo soquete explícito (-S). Nunca por TMUX_TMPDIR: com a pasta ainda inexistente, o tmux 3.6 cai no servidor
# PADRÃO de quem roda, e um kill-server derruba as sessões dele (aconteceu em 13/11/2026 às 06:17:54; ver PARIDADE.md, "Onda de tela 1").
tx() { [ -d $P/tx ] || return 0; env -u TMUX -u TMUX_TMPDIR tmux -S $P/tx/soquete "$@"; }
derrubar() {
  tx kill-server 2>/dev/null || true
  [ -S $P/txa/tmux-$(id -u)/default ] && env -u TMUX -u TMUX_TMPDIR tmux -S $P/txa/tmux-$(id -u)/default kill-server 2>/dev/null || true
  for porta in $PORTA $MOTOR; do # quem sobrou escutando, só se nasceu desta pasta do app
    pid=$(ss -ltnpH "sport = :$porta" | grep -o 'pid=[0-9]*' | cut -d= -f2 | head -1 || true)
    [ -n "$pid" ] && [ "$(readlink "/proc/$pid/cwd")" = "$PWD" ] && kill "$pid" || true
  done
}
case "${1:-estado}" in
  derrubar) derrubar; echo "prévia derrubada (as pastas em $P ficam; apague à mão se quiser)";;
  estado) ss -ltnpH "sport = :$PORTA" | grep -o 'pid=[0-9]*' || echo "nada escuta em $PORTA"; tx list-sessions 2>/dev/null || true;;
  subir)
    derrubar; sleep 0.5
    mkdir -p -m 700 $P/tx $P/txa; mkdir -p $P/dados/Koema-area $P/dados/work/exemplo $P/hub/_estado $P/casa $P/modelos $P/falsos
    rm -rf $P/dist-web; cp -a "${2:-dist-web}" $P/dist-web
    [ -f $P/modelos/routing-policy.json ] || node teste/modelos_ensaio.mjs $P/modelos > /dev/null
    [ -f $P/dados/raizes.json ] || echo '{}' > $P/dados/raizes.json
    : >> $P/eventos.jsonl
    python3 teste/previa_tela1_dados.py $P
    AMB="KOEMA_UI_AMBIENTE=previa KOEMA_UI_PROCEDENCIA=demonstracao KOEMA_UI_PORT=$PORTA KOEMA_UI_SO_LEITURA=0 KOEMA_UI_SEM_DECISAO=1 KOEMA_UI_DADOS=$P/dados KOEMA_UI_DIST=$P/dist-web KOEMA_UI_MODELO_SIMULADO=1 KOEMA_LLM_URL=http://127.0.0.1:$MOTOR \
KOEMA_INBOX_PORTA=9 KOEMA_INBOX_DIR=$P/inbox KOEMA_MODELOS_DIR=$P/modelos_estado KOEMA_MODELOS_POLITICA=$P/modelos/routing-policy.json KOEMA_MODELOS_SEMENTE=$P/modelos/semente.json KOEMA_FLUXOS_DIR=$P/fluxos \
KOEMA_UI_TERMINAL_PREFIXO=kapp-previa- KOEMA_UI_RAIZES_TERMINAL=$P/dados/work KOEMA_PREDADOR_RAIZ=$P/predador KOEMA_PREDADOR_QUARENTENA=$P/quarentena.jsonl \
KOEMA_CANVAS_FONTE=$P/fonte KOEMA_UI_HUB=$P/hub KOEMA_UI_DECISOES=$P/decisoes_nao_existe.json KOEMA_UI_EVENTOS=$P/eventos.jsonl KOEMA_UI_TMUX_DIR=$P/txa KOEMA_ASSINATURAS_BIN=$P/falsos KOEMA_ASSINATURAS_BASE=$P/assin-base HOME=$P/casa"
    tx new-session -d -s koema-previa -n ponte "env $AMB node servidor/koema-ui.mjs 2>&1 | tee $P/ponte.log"
    tx new-window -t koema-previa -n motor "env SIM_PORTA=$MOTOR SIM_WORK=$P/dados/work SIM_EXTRA=simulado-rapido node teste/motor_simulado_r6.mjs 2>&1 | tee $P/motor.log"
    for _ in $(seq 40); do ss -ltnH "sport = :$PORTA" | grep -q . && break; sleep 0.25; done
    pid=$(ss -ltnpH "sport = :$PORTA" | grep -o 'pid=[0-9]*' | cut -d= -f2 | head -1 || true)
    [ -n "$pid" ] && echo "prévia no ar: http://127.0.0.1:$PORTA/  (ponte PID $pid; sessão tmux koema-previa no soquete $P/tx/soquete)" || { echo "a prévia não subiu: veja $P/ponte.log"; exit 1; };;
  *) echo "uso: $0 subir [pasta-do-build] | derrubar | estado"; exit 2;;
esac
