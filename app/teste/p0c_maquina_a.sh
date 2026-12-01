#!/usr/bin/env bash
set -euo pipefail
# O líder executa no maquina-a a partir desta cópia. Nenhuma aquisição de bytes.
repo=$(pwd -P)
test -f "$repo/servidor/plataforma/runtime_privado.mjs"
fixture="$repo/teste/p0c/bancada"
mkdir -p "$fixture/home" "$fixture/prints" "$fixture/tx" "$fixture/tmp"
args=(--unshare-all --die-with-parent --new-session --clearenv
 --ro-bind /usr /usr --ro-bind /bin /bin --ro-bind /lib /lib
 --proc /proc --dev /dev --tmpfs /tmp --ro-bind "$repo" /app --bind "$fixture" /fixture
 --setenv HOME /fixture/home --setenv PATH /usr/bin:/bin --setenv TMPDIR /fixture/tmp
 --setenv KOEMA_TESTE_TMP /fixture/tmp --setenv LANG C.UTF-8 --setenv PYTHONDONTWRITEBYTECODE 1
 --setenv R10_DIR /fixture --setenv R10_TMUX_DIR /fixture/tx --setenv R10_SEM_BUILD 1
 --setenv KOEMA_PRINTS /fixture/prints --chdir /app)
for d in /lib64 /etc/fonts /etc/ld.so.cache /opt/google/chrome; do
 if [[ -e "$d" ]]; then args+=(--ro-bind "$d" "$d"); fi
done
# Não monta GPU, casa, socket, perfil ou rede do dono. Modelo deve caber no modo CPU.
case "${1:-real}" in
 real) roteiro='node teste/p0c_real_driver.mjs' ;;
 regressao) roteiro='node teste/p0b_real_teste.mjs && node teste/harness_teste.mjs && node teste/onda19e_portatil_teste.mjs' ;;
 visual) roteiro='./node_modules/.bin/vite build --configLoader runner --config vite.web.config.ts --outDir /fixture/dist-web && xvfb-run -a python3 teste/p0c_portatil_tela.py' ;;
 *) echo 'Uso: bash teste/p0c_maquina_a.sh [real|regressao|visual]' >&2; exit 2 ;;
esac
bwrap "${args[@]}" bash -c "$roteiro" 2>&1 | tee "$repo/teste/p0c/maquina-a-${1:-real}.txt"
