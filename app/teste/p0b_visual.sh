#!/usr/bin/env bash
set -euo pipefail
# Executar exclusivamente na cópia F3. Sem instalação, rede externa ou perfis reais.
repo=$(pwd -P)
test -f "$repo/teste/p0b_portatil_tela.py"
fixture="$repo/teste/p0b/bancada"
mkdir -p "$fixture/home" "$fixture/prints" "$fixture/tx" "$fixture/tmp"
args=(--unshare-all --die-with-parent --new-session --clearenv
  --ro-bind /usr /usr --ro-bind /bin /bin --ro-bind /lib /lib
  --proc /proc --dev /dev --tmpfs /tmp
  --ro-bind "$repo" /app --bind "$fixture" /fixture
  --setenv HOME /fixture/home --setenv PATH /usr/bin:/bin
  --setenv KOEMA_TESTE_TMP /fixture/tmp --setenv TMPDIR /fixture/tmp --setenv LANG C.UTF-8 --setenv PYTHONDONTWRITEBYTECODE 1
  --setenv R10_DIR /fixture --setenv R10_TMUX_DIR /fixture/tx
  --setenv R10_SEM_BUILD 1 --setenv KOEMA_PRINTS /fixture/prints
  --chdir /app)
for d in /lib64 /etc/fonts /etc/ld.so.cache /opt/google/chrome; do
 if [[ -e "$d" ]]; then args+=(--ro-bind "$d" "$d"); fi
done
bwrap "${args[@]}" bash -c './node_modules/.bin/vite build --configLoader runner --config vite.web.config.ts --outDir /fixture/dist-web && node teste/p0b_real_teste.mjs && node teste/harness_teste.mjs && node teste/onda19e_portatil_teste.mjs && xvfb-run -a python3 teste/p0b_portatil_tela.py' 2>&1 | tee "$repo/teste/p0b/Chromium.txt"
