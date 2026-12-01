#!/usr/bin/env bash
# Fallback de empacotamento .deb para Linux.
#
# Por quê: `electron-builder --linux deb` usa o fpm empacotado (ruby baixado em
# ~/.cache/electron-builder/fpm@2.1.4/...). Nesta máquina (Fedora 44) esse ruby
# precisa de libcrypt.so.1, que só existe no pacote libxcrypt-compat — não
# instalado e que não podemos instalar (sem sudo, sem mexer no sistema). Sem
# dpkg-deb também instalado aqui, construímos o .deb à mão com ferramentas
# padrão (ar, tar, xz), replicando exatamente o que o electron-builder já monta
# em dist/linux-unpacked (ponte, ícones, fuses) e os mesmos scripts de pós
# instalação que o electron-builder usaria (node_modules/app-builder-lib/templates/linux/*.tpl).
#
# shortcut: não reproduz Section/triggers/md5sums que o dpkg real geraria;
# upgrade: se este host ganhar libxcrypt-compat (ou dpkg-deb), voltar a usar
# `npx electron-builder --linux deb`.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

PKG_NAME="koema-canvas"
PRODUCT_NAME="Koema"
VERSION="$(node -p "require('./package.json').version")"
ARCH="amd64"
MAINTAINER="Koema <koema@localhost>"
HOMEPAGE="$(node -p "require('./package.json').homepage || ''")"  # vazio enquanto o produto não tem site: a linha Homepage some do controle
DESCRIPTION="$(node -p "require('./package.json').description")"
SYNOPSIS="$(node -p "require('./package.json').build.linux.synopsis")"
UNPACKED="dist/linux-unpacked"
OUT_DEB="dist/${PRODUCT_NAME}-${VERSION}-amd64.deb"
DEPENDS="libgtk-3-0, libnotify4, libnss3, libxss1, libxtst6, xdg-utils, libatspi2.0-0, libuuid1, libsecret-1-0"
RECOMMENDS="libappindicator3-1"

if [ ! -x "$UNPACKED/$PKG_NAME" ]; then
  echo "faltou $UNPACKED/$PKG_NAME — rode antes: npx electron-builder --linux dir" >&2
  exit 1
fi

WORK="$(mktemp -d "${TMPDIR:-/tmp}/koema-deb-build.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
DATA="$WORK/data"
CONTROL="$WORK/control"
mkdir -p "$DATA/opt/$PRODUCT_NAME" "$DATA/usr/share/applications" "$CONTROL"

echo "· copiando $UNPACKED -> opt/$PRODUCT_NAME"
cp -a "$UNPACKED/." "$DATA/opt/$PRODUCT_NAME/"

echo "· ícones hicolor"
for n in 16 24 32 48 64 128 256 512; do
  d="$DATA/usr/share/icons/hicolor/${n}x${n}/apps"
  mkdir -p "$d"
  cp "build/icons/${n}x${n}.png" "$d/${PKG_NAME}.png"
done

echo "· .desktop (mesmos campos que LinuxTargetHelper.computeDesktopEntry geraria)"
cat > "$DATA/usr/share/applications/${PKG_NAME}.desktop" <<EOF
[Desktop Entry]
Name=${PRODUCT_NAME}
Exec=/opt/${PRODUCT_NAME}/${PKG_NAME} %U
Terminal=false
Type=Application
Icon=${PKG_NAME}
StartupWMClass=${PKG_NAME}
Comment=${DESCRIPTION}
Categories=Office;
EOF

echo "· postinst / postrm (templates do electron-builder, variáveis preenchidas)"
sed -e "s/\${executable}/${PKG_NAME}/g" -e "s/\${sanitizedProductName}/${PRODUCT_NAME}/g" \
  node_modules/app-builder-lib/templates/linux/after-install.tpl > "$CONTROL/postinst"
sed -e "s/\${executable}/${PKG_NAME}/g" -e "s/\${sanitizedProductName}/${PRODUCT_NAME}/g" \
  node_modules/app-builder-lib/templates/linux/after-remove.tpl > "$CONTROL/postrm"
chmod 0755 "$CONTROL/postinst" "$CONTROL/postrm"

INSTALLED_SIZE_KB=$(du -sk "$DATA" | cut -f1)

cat > "$CONTROL/control" <<EOF
Package: ${PKG_NAME}
Version: ${VERSION}
Priority: optional
Architecture: ${ARCH}
Maintainer: ${MAINTAINER}
Installed-Size: ${INSTALLED_SIZE_KB}
Depends: ${DEPENDS}
Recommends: ${RECOMMENDS}
Homepage: ${HOMEPAGE}
Description: ${SYNOPSIS}
 ${DESCRIPTION}
EOF
[ -n "$HOMEPAGE" ] || sed -i '/^Homepage: $/d' "$CONTROL/control"  # sem site informado, o campo não entra

echo "· md5sums"
( cd "$DATA" && find . -type f -printf '%P\0' | xargs -0 md5sum ) > "$CONTROL/md5sums"

echo "· compactando control.tar.xz e data.tar.xz (dono/grupo root, como um .deb real)"
tar --numeric-owner --owner=0 --group=0 -cJf "$WORK/control.tar.xz" -C "$CONTROL" .
tar --numeric-owner --owner=0 --group=0 -cJf "$WORK/data.tar.xz" -C "$DATA" .
echo "2.0" > "$WORK/debian-binary"

mkdir -p dist
OUT_DEB_ABS="$ROOT/$OUT_DEB"
rm -f "$OUT_DEB_ABS"
( cd "$WORK" && ar rc "$OUT_DEB_ABS" debian-binary control.tar.xz data.tar.xz )

echo "· pronto: $OUT_DEB ($(du -h "$OUT_DEB_ABS" | cut -f1))"
sha256sum "$OUT_DEB_ABS"
