#!/usr/bin/env bash
# Gera tudo o que a troca instala: build web (servido pela ponte), build do Electron e o pacote em pasta (dist/linux-unpacked).
# Por que não é só `electron-builder --dir`: sem a lista de arquivos, o pacote engole a pasta inteira (backups, prints, logs),
# e um log que cresce durante o empacotamento desalinha o app.asar: o Electron sai com código 1, sem mensagem (medido em 12/11/2026).
# Por isso: só os arquivos do app entram, o log do empacotador fica fora da árvore até o fim, e o asar é conferido no final.
set -euo pipefail
cd "$(dirname "$0")"
npx tsc -b
npm run build:web
npx vite build
# o manifesto da camada 3 é só do build:time (ponte protegida); aqui a ponte instalada é a comum e ele barraria a subida
rm -f dist-electron/integridade.json
LOG="$(mktemp)"
npx electron-builder --dir "-c.files=dist-electron/**" "-c.files=dist-renderer/**" "-c.files=package.json" > "$LOG" 2>&1 || { tail -20 "$LOG"; exit 1; }
cp "$LOG" electron_builder.log
node troca/confere_asar.cjs dist/linux-unpacked/resources/app.asar
echo "pacote pronto: $(du -sh dist/linux-unpacked | cut -f1) em dist/linux-unpacked"
