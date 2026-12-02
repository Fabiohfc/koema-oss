#!/bin/bash
# Suíte completa com pasta temporária própria, apagada no fim: os testes que não limpam o que criam
# lotavam as entradas do /tmp (02/12: 775 mil pastas, Steam e app pararam). Uso: scripts/testar.sh [padrão]
set -u
cd "$(dirname "$0")/.."
# Fora da home: a pasta de trabalho das assinaturas recusa base dentro da home.
dir="$(mktemp -d "${TMPDIR:-/tmp}/koema-suite-XXXXXX")"
trap 'rm -rf -- "$dir"' EXIT
TMPDIR="$dir" node --test --test-concurrency=4 --test-timeout=180000 "${1:-teste/*_teste.mjs}"
