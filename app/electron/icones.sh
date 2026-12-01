#!/usr/bin/env bash
# Onda 19e · gera todos os ícones do app a partir do avatar da Koema (src/assets/personagens/av_koema_512.png, que NÃO sai do lugar).
# Até 48 px vale um recorte mais fechado (rosto e flor): o avatar inteiro vira borrão nesses tamanhos. De 64 px para cima, o avatar inteiro.
# Saídas: build/icon.png (512), build/icon.ico (16 a 256), build/icons/NxN.png (Linux), public/icone-N.png (favicon e manifesto da web).
# Precisa do ImageMagick (`magick`). Rodar de novo só quando o avatar mudar.
set -euo pipefail
cd "$(dirname "$0")/.."
MESTRE=src/assets/personagens/av_koema_512.png
RECORTE=300x300+130+105 # rosto e flor
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
mkdir -p build/icons public
gera() { # tamanho → arquivo
  if [ "$1" -le 48 ]; then magick "$MESTRE" -crop "$RECORTE" +repage \( -size 300x300 xc:none -fill white -draw "roundrectangle 0,0 299,299 66,66" \) -alpha set -compose DstIn -composite -filter Lanczos -resize "$1x$1" -unsharp 0x0.6 -strip "$2"
  else magick "$MESTRE" -filter Lanczos -resize "$1x$1" -strip "$2"; fi
}
for n in 16 24 32 48 64 128 256 512; do gera "$n" "build/icons/${n}x${n}.png"; done
cp build/icons/512x512.png build/icon.png
for n in 16 24 32 48 64 128 256; do cp "build/icons/${n}x${n}.png" "$T/$n.png"; done
magick "$T/16.png" "$T/24.png" "$T/32.png" "$T/48.png" "$T/64.png" "$T/128.png" "$T/256.png" build/icon.ico
for n in 16 32 48 64 192 512; do gera "$n" "public/icone-$n.png"; done
echo "ícones gerados: $(ls build/icons | wc -l) tamanhos Linux, build/icon.ico ($(magick identify build/icon.ico | wc -l) imagens), $(ls public/icone-*.png | wc -l) da web"
