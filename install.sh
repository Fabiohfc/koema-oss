#!/usr/bin/env bash
# Koema · instalação em macOS e Linux. Não usa sudo e não instala nada no sistema: confere o que falta e diz como instalar.
# Uso: curl -fsSL https://raw.githubusercontent.com/Fabiohfc/koema-oss/main/install.sh | bash
set -euo pipefail
DESTINO="${KOEMA_DIR:-$HOME/koema-oss}"
falta() { echo "Falta: $1"; echo "  $2"; exit 1; }
case "$(uname -s)" in
  Darwin) dica_node="brew install node@22   (ou https://nodejs.org)"; dica_git="xcode-select --install   (ou brew install git)";;
  *)      dica_node="use o gerenciador do seu sistema (ex.: sudo apt install nodejs / sudo dnf install nodejs) ou https://nodejs.org"; dica_git="sudo apt install git   (ou dnf/pacman)";;
esac
command -v git >/dev/null || falta "git" "$dica_git"
command -v node >/dev/null || falta "Node.js 22+" "$dica_node"
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 22 ] || falta "Node.js 22+ (este é $(node -v))" "$dica_node"
if [ -d "$DESTINO/.git" ]; then echo "Atualizando $DESTINO"; git -C "$DESTINO" pull --ff-only
else echo "Baixando a Koema em $DESTINO"; git clone --depth 1 https://github.com/Fabiohfc/koema-oss.git "$DESTINO"; fi
cd "$DESTINO/app"
ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci --no-audit --no-fund
echo
echo "Pronto. Para abrir a Koema:  cd \"$DESTINO/app\" && npm start"
echo "Na primeira tela: entre com a sua conta Claude ou clique em \"Usar grátis, sem conta\"."
