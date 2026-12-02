#!/bin/bash
# Suíte completa com pasta temporária própria, apagada no fim: os testes que não limpam o que criam
# lotavam as entradas do /tmp (02/12: 775 mil pastas, Steam e app pararam). Uso: scripts/testar.sh [padrão]
set -u
cd "$(dirname "$0")/.."
base="${XDG_CACHE_HOME:-$HOME/.cache}/koema-testes"
mkdir -p "$base"
dir="$(mktemp -d "$base/suite-XXXXXX")"
trap 'rm -rf -- "$dir"' EXIT
TMPDIR="$dir" node --test --test-concurrency=4 --test-timeout=180000 "${1:-teste/*_teste.mjs}"
