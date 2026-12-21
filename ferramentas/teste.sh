#!/bin/bash
# Teste do koema-objetivo: dono, passo, recusa de dono antigo, kill -9 e retomada por outro processo, corrida de pegar.
set -u; export KOEMA_OBJETIVOS=$(mktemp -d); O=${KOEMA_OBJETIVO_CLI:-~/.local/bin/koema-objetivo}; f=0
ok(){ if eval "$2"; then echo "ok   $1"; else echo "FALHA $1"; f=1; fi; }
$O abrir t1 "contar até 4" --criterio "4 passos" >/dev/null
ok "A pega"            '$O pegar t1 A >/dev/null'
ok "B não rouba dono vivo" '! $O pegar t1 B >/dev/null; [ $? -eq 0 ]'
$O pegar t1 B >/dev/null; ok "código 3 p/ dono vivo" '[ $? -eq 3 ]'
$O passo t1 A "passo 1" >/dev/null; $O passo t1 A "passo 2" >/dev/null
# A morre com kill -9 no meio de um laço de passos
( while true; do $O bater t1 A >/dev/null; sleep 0.05; done ) & P=$!; sleep 0.3; kill -9 $P; wait $P 2>/dev/null
sleep 1.2
ok "parados acha t1"   '$O parados --apos 1 | grep -q "\"t1\""'
ok "B retoma após A parar" '$O pegar t1 B --parado-apos 1 >/dev/null'
$O passo t1 A "passo velho" >/dev/null; ok "escrita de A recusada (3)" '[ $? -eq 3 ]'
ok "retomar lista passos feitos" '$O retomar t1 | grep -q "passo 2"'
ok "passo velho não entrou" '! $O ver t1 | grep -q "passo velho"'
$O passo t1 B "passo 3" >/dev/null; $O passo t1 B "passo 4" >/dev/null
ok "B conclui"         '$O concluir t1 B "4 passos" >/dev/null'
ok "concluído some de parados" '! $O parados --apos 0 | grep -q t1'
# corrida: 8 processos pegam ao mesmo tempo um objetivo livre; só 1 pode ganhar
$O abrir t2 "corrida" >/dev/null
for i in $(seq 8); do ( $O pegar t2 W$i --parado-apos 999 >/dev/null && echo W$i ) & done > $KOEMA_OBJETIVOS/ganhou; wait
ok "corrida: exatamente 1 dono" '[ $(wc -l < $KOEMA_OBJETIVOS/ganhou) -eq 1 ]'
ok "json válido"       'python3 -c "import json;json.load(open(\"$KOEMA_OBJETIVOS/objetivos.json\"))"'
# app: --host gravado e visível em parados; pausar tira de parados; abrir de novo reabre
$O abrir app-x "do app" --host app >/dev/null; $O pegar app-x app:1 >/dev/null
ok "host gravado"      '$O ver app-x | grep -q "\"host\": \"app\""'
ok "parados mostra host" '$O parados --apos -1 | grep -q "\"host\": \"app\""'
ok "pausar"            '$O pausar app-x app:1 "teto" >/dev/null'
ok "pausado some de parados" '! $O parados --apos -1 | grep -q app-x'
ok "reabrir pausado"   '$O abrir app-x "de novo" >/dev/null'
rm -rf $KOEMA_OBJETIVOS; exit $f
