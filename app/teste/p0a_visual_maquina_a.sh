#!/usr/bin/env bash
set -euo pipefail
# Executar no maquina-a, fora do sandbox global, a partir desta cópia. Sem --no-sandbox.
repo=$(pwd -P)
test -f "$repo/teste/p0a_portatil_tela.py"
fixture="$repo/teste/p0a/bancada"
mkdir -p "$fixture/home" "$fixture/prints" "$fixture/tx"
test -f "$repo/teste/p0a/dist-web/index.html"
cp -a "$repo/teste/p0a/dist-web" "$fixture/"
args=(--unshare-all --die-with-parent --new-session --clearenv
  --ro-bind /usr /usr --ro-bind /bin /bin --ro-bind /lib /lib
  --proc /proc --dev /dev --tmpfs /tmp
  --ro-bind "$repo" /app --bind "$fixture" /fixture
  --setenv HOME /fixture/home --setenv PATH /usr/bin:/bin
  --setenv LANG C.UTF-8 --setenv PYTHONDONTWRITEBYTECODE 1
  --setenv R10_DIR /fixture --setenv R10_TMUX_DIR /fixture/tx
  --setenv R10_SEM_BUILD 1 --setenv KOEMA_PRINTS /fixture/prints
  --chdir /app)
for d in /lib64 /etc/fonts /etc/ld.so.cache /opt/google/chrome; do
  if [[ -e "$d" ]]; then args+=(--ro-bind "$d" "$d"); fi
done
# bwrap sobe somente lo. As guardas do Python e do harness seguem obrigatórias.
bwrap "${args[@]}" xvfb-run -a python3 teste/p0a_portatil_tela.py 2>&1 | tee "$repo/teste/p0a/Chromium-maquina-a.txt"
