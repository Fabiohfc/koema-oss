# Koema · instalação no Windows (PowerShell). Não pede administrador e não instala nada no sistema: confere o que falta e diz como instalar.
# Uso: iex (irm https://raw.githubusercontent.com/Fabiohfc/koema-oss/main/install.ps1)
$ErrorActionPreference = 'Stop'
$destino = if ($env:KOEMA_DIR) { $env:KOEMA_DIR } else { Join-Path $HOME 'koema-oss' }
function Falta($o, $dica) { Write-Host "Falta: $o" -ForegroundColor Red; Write-Host "  $dica"; exit 1 }
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Falta 'git' 'winget install --id Git.Git' }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Falta 'Node.js 22+' 'winget install --id OpenJS.NodeJS.LTS' }
$maior = [int]((node -p "process.versions.node.split('.')[0]"))
if ($maior -lt 22) { Falta "Node.js 22+ (este é $(node -v))" 'winget upgrade --id OpenJS.NodeJS.LTS' }
if (Test-Path (Join-Path $destino '.git')) { Write-Host "Atualizando $destino"; git -C $destino pull --ff-only }
else { Write-Host "Baixando a Koema em $destino"; git clone --depth 1 https://github.com/Fabiohfc/koema-oss.git $destino }
Set-Location (Join-Path $destino 'app')
$env:ELECTRON_SKIP_BINARY_DOWNLOAD = '1'
npm ci --no-audit --no-fund
Write-Host ''
Write-Host "Pronto. Para abrir a Koema:  cd `"$destino\app`"; npm start" -ForegroundColor Green
