#!/bin/bash
# Suíte completa com pasta temporária própria, apagada no fim: os testes que não limpam o que criam
# lotavam as entradas do /tmp (02/12: 775 mil pastas, Steam e app pararam). Uso: scripts/testar.sh [padrão]
set -u
cd "$(dirname "$0")/.."
# Fora da home: a pasta de trabalho das assinaturas recusa base dentro da home.
dir="$(mktemp -d "${TMPDIR:-/tmp}/k.XXXXXX")"
trap 'rm -rf -- "$dir"' EXIT
# vazamento_tmp.mjs roda o node --test numa subpasta nova de $dir e falha listando o que os testes deixaram nela (10/12: inodes do /tmp).
TMPDIR="$dir" node scripts/vazamento_tmp.mjs "${1:-teste/*_teste.mjs}"
