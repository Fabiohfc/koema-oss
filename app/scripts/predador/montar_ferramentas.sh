#!/usr/bin/env bash
# Monta build/predador-tools/{linux-x64,win-x64}: REA, Craft Anything e CLI-Anything DENTRO do pacote da Koema (o Predador usa só isto).
# Tudo fixado por versão e sha256 conferido (release oficial). Sem sudo, sem instalar nada no sistema. Uso: scripts/predador/montar_ferramentas.sh [linux-x64|win-x64 ...]
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
CACHE="$RAIZ/build/.cache-predador"; SAIDA="$RAIZ/build/predador-tools"; AQUI="$RAIZ/scripts/predador"
mkdir -p "$CACHE"

NODE_V=24.22.1; CRAFT_V=0.6.0; PY_TAG=20261026; PY_V=3.12.16; REA_V=6.8.0; CLI_ANYTHING_COMMIT=34f519533bc175d2fe287ab8316b0dd99bb9cc43
declare -A SHA=(
  [node-v$NODE_V-linux-x64.tar.xz]=6c172a9ab6718f7b801fb5a7bd486af2ee5e32758086a04b84fcce2aa77095e6
  [node-v$NODE_V-win-x64.zip]=d2046d28c2c3dcd211ac5145c0bf30e2047ef9dfb306693c8c6e2eccd8b95fa5
  [craft-anything-$CRAFT_V-linux-x86_64.tar.gz]=cbc65972a8eb4c89ed74b99bcf14aa5ea0f7aa9da709def38da79ccacc5e07a0
  [craft-anything-$CRAFT_V-windows-x64-portable.zip]=c8ce6eded503b17f5995e2e3b75fafd52c62d71f014ce2ebc6da7ccb4542a12f
  [cpython-$PY_V+$PY_TAG-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz]=ce4f6d0a6cfdb3bed6e44c2f9affd85943c76a42e25ad3a259002f31d6fb8a20
  [cpython-$PY_V+$PY_TAG-x86_64-pc-windows-msvc-install_only_stripped.tar.gz]=1f2ab53880fc67ea323398c6388e05af28addc99a8e389209f08a51fdff4b149
  [click-8.1.8-py3-none-any.whl]=63c132bbbed01578a06712a2d1f497bb62d9c1c0d329b7903a866228027263b2
  [colorama-0.4.6-py2.py3-none-any.whl]=4f1d9991f5acc0ca119f9d443620b77f9d6b33703e51011c16baf57afb285fc6
)
declare -A URL=(
  [node-v$NODE_V-linux-x64.tar.xz]=https://nodejs.org/dist/v$NODE_V/node-v$NODE_V-linux-x64.tar.xz
  [node-v$NODE_V-win-x64.zip]=https://nodejs.org/dist/v$NODE_V/node-v$NODE_V-win-x64.zip
  [craft-anything-$CRAFT_V-linux-x86_64.tar.gz]=https://github.com/storytold/craft-anything/releases/download/v$CRAFT_V/craft-anything-$CRAFT_V-linux-x86_64.tar.gz
  [craft-anything-$CRAFT_V-windows-x64-portable.zip]=https://github.com/storytold/craft-anything/releases/download/v$CRAFT_V/craft-anything-$CRAFT_V-windows-x64-portable.zip
  [cpython-$PY_V+$PY_TAG-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz]=https://github.com/astral-sh/python-build-standalone/releases/download/$PY_TAG/cpython-$PY_V%2B$PY_TAG-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz
  [cpython-$PY_V+$PY_TAG-x86_64-pc-windows-msvc-install_only_stripped.tar.gz]=https://github.com/astral-sh/python-build-standalone/releases/download/$PY_TAG/cpython-$PY_V%2B$PY_TAG-x86_64-pc-windows-msvc-install_only_stripped.tar.gz
  [click-8.1.8-py3-none-any.whl]=https://files.pythonhosted.org/packages/7e/d4/7ebdbd03970677812aac39c869717059dbb71a4cfc033ca6e5221787892c/click-8.1.8-py3-none-any.whl
  [colorama-0.4.6-py2.py3-none-any.whl]=https://files.pythonhosted.org/packages/d1/d6/3965ed04c63042e047cb6a3e6ed1a63a35087b6a609aa3a15ed8ac56c221/colorama-0.4.6-py2.py3-none-any.whl
)
baixa() { # baixa uma vez para o cache e confere o sha256 publicado
  local f="$1"
  if [ ! -f "$CACHE/$f" ]; then curl -fsSL -o "$CACHE/$f.parcial" "${URL[$f]}"; mv "$CACHE/$f.parcial" "$CACHE/$f"; fi
  echo "${SHA[$f]}  $CACHE/$f" | sha256sum -c --quiet - || { rm -f "$CACHE/$f"; echo "sha256 não bate: $f" >&2; exit 1; }
}
unzip_py() { python3 -I -c 'import sys,zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])' "$1" "$2"; }

# CLI-Anything: método + catálogo, do commit fixado (Apache-2.0)
FONTE_CLI="$CACHE/CLI-Anything-$CLI_ANYTHING_COMMIT"
if [ ! -d "$FONTE_CLI" ]; then
  git clone -q --filter=blob:none --no-checkout https://github.com/HKUDS/CLI-Anything "$FONTE_CLI.tmp"
  git -C "$FONTE_CLI.tmp" checkout -q "$CLI_ANYTHING_COMMIT" -- cli-anything-plugin registry.json LICENSE
  mv "$FONTE_CLI.tmp" "$FONTE_CLI"
fi

monta() {
  local alvo="$1" d="$SAIDA/$1" t; t="$(mktemp -d)"
  rm -rf "$d"; mkdir -p "$d"/{node,rea,craft,cli-anything/plugin,licencas}
  if [ "$alvo" = linux-x64 ]; then
    baixa "node-v$NODE_V-linux-x64.tar.xz"; tar -xJf "$CACHE/node-v$NODE_V-linux-x64.tar.xz" -C "$t"
    install -m755 "$t/node-v$NODE_V-linux-x64/bin/node" "$d/node/node"; cp "$t/node-v$NODE_V-linux-x64/LICENSE" "$d/licencas/node-LICENSE"
    baixa "craft-anything-$CRAFT_V-linux-x86_64.tar.gz"; tar -xzf "$CACHE/craft-anything-$CRAFT_V-linux-x86_64.tar.gz" -C "$t"
    install -m755 "$t/craft-anything-$CRAFT_V-linux-x86_64/bin/craft-anything-cli" "$d/craft/"
    cp "$t/craft-anything-$CRAFT_V-linux-x86_64/share/doc/"*/{LICENSE-APACHE,LICENSE-MIT,NOTICE} "$d/craft/"
    baixa "cpython-$PY_V+$PY_TAG-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz"; tar -xzf "$CACHE/cpython-$PY_V+$PY_TAG-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz" -C "$d"
    local site="$d/python/lib/python3.12/site-packages" os=linux
  else
    baixa "node-v$NODE_V-win-x64.zip"; unzip_py "$CACHE/node-v$NODE_V-win-x64.zip" "$t"
    cp "$t/node-v$NODE_V-win-x64/node.exe" "$d/node/"; cp "$t/node-v$NODE_V-win-x64/LICENSE" "$d/licencas/node-LICENSE"
    baixa "craft-anything-$CRAFT_V-windows-x64-portable.zip"; unzip_py "$CACHE/craft-anything-$CRAFT_V-windows-x64-portable.zip" "$t"
    cp "$t/craft-anything-$CRAFT_V-windows-x64-portable/"{craft-anything-cli.exe,LICENSE-APACHE,LICENSE-MIT,NOTICE} "$d/craft/"
    baixa "cpython-$PY_V+$PY_TAG-x86_64-pc-windows-msvc-install_only_stripped.tar.gz"; tar -xzf "$CACHE/cpython-$PY_V+$PY_TAG-x86_64-pc-windows-msvc-install_only_stripped.tar.gz" -C "$d"
    local site="$d/python/Lib/site-packages" os=win32
    baixa colorama-0.4.6-py2.py3-none-any.whl; unzip_py "$CACHE/colorama-0.4.6-py2.py3-none-any.whl" "$site"
  fi
  # o Python só roda o adaptador e as CLIs geradas: sem Tk, IDLE, pip nem cabeçalhos de compilação
  rm -rf "$d"/python/{include,tcl,libs} "$d"/python/lib/{tcl*,tk*,itcl*,libtcl*} "$site"/pip* "$site/../"{idlelib,tkinter,turtledemo,ensurepip} "$d"/python/Lib/{idlelib,tkinter,turtledemo,ensurepip}
  baixa click-8.1.8-py3-none-any.whl; unzip_py "$CACHE/click-8.1.8-py3-none-any.whl" "$site"
  # REA: o lockfile fixa cada pacote por sha512 (npm confere); sem scripts de instalação; frida (instrumentação, roda código do alvo) fica fora
  cp "$AQUI/rea-runtime/package.json" "$AQUI/rea-runtime/package-lock.json" "$d/rea/"
  (cd "$d/rea" && npm ci --no-audit --no-fund --ignore-scripts --omit=dev --os="$os" --cpu=x64 >/dev/null)
  rm -rf "$d/rea/node_modules/frida"
  grep -q "\"version\": \"$REA_V\"" "$d/rea/node_modules/rea-agents/package.json"
  cp "$d/rea/node_modules/rea-agents/LICENSE" "$d/licencas/rea-LICENSE"
  cp -r "$FONTE_CLI/cli-anything-plugin/"{HARNESS.md,README.md,LICENSE,commands,guides,templates,repl_skin.py,skill_generator.py} "$d/cli-anything/plugin/"
  cp "$FONTE_CLI/registry.json" "$d/cli-anything/"; cp "$FONTE_CLI/LICENSE" "$d/licencas/cli-anything-LICENSE"
  cp "$AQUI/koema_cli_anything_mcp.py" "$d/"
  cp "$d/craft/LICENSE-APACHE" "$d/licencas/craft-anything-LICENSE-APACHE"; find "$d/python" -maxdepth 3 -name 'LICENSE.txt' -exec cp {} "$d/licencas/python-LICENSE.txt" \; -quit
  printf '{"alvo":"%s","node":"%s","rea":"%s","craft":"%s","python":"%s+%s","cli_anything":"%s"}\n' "$alvo" "$NODE_V" "$REA_V" "$CRAFT_V" "$PY_V" "$PY_TAG" "$CLI_ANYTHING_COMMIT" > "$d/versoes.json"
  rm -rf "$t"; echo "$alvo: $(du -sh "$d" | cut -f1)"
}
for alvo in "${@:-linux-x64 win-x64}"; do for a in $alvo; do monta "$a"; done; done
