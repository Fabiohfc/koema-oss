# Koema · instalação no Windows (PowerShell), de ponta a ponta e sem administrador.
# Uso: iex (irm https://raw.githubusercontent.com/Fabiohfc/koema-oss/main/install.ps1)
# Instala só no seu usuário o que faltar: Node.js (cópia própria da Koema), Git e Claude Code. Baixa a Koema, cria os atalhos
# (Área de Trabalho e Menu Iniciar) e abre a Koema no navegador. Rodar de novo atualiza.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$destino = if ($env:KOEMA_DIR) { $env:KOEMA_DIR } else { Join-Path $HOME 'koema-oss' }
$casa = Join-Path $env:LOCALAPPDATA 'Koema'
New-Item -ItemType Directory -Force $casa | Out-Null
function Passo($t) { Write-Host "`n> $t" -ForegroundColor Cyan }
# throw, não exit: rodando por `iex`, exit fecharia a janela da pessoa junto com a mensagem de erro
function Pare($t) { throw "Não deu: $t" }
# KOEMA_FONTE/KOEMA_RAMO: outro repositório ou ramo (teste de uma versão antes de publicar); o padrão é o público
$fonte = if ($env:KOEMA_FONTE) { $env:KOEMA_FONTE } else { 'https://github.com/Fabiohfc/koema-oss.git' }
$ramo = if ($env:KOEMA_RAMO) { $env:KOEMA_RAMO } else { 'main' }
function Tem($c) { [bool](Get-Command $c -ErrorAction SilentlyContinue) }
function NoPath($dir) { if ($env:Path -notlike "*$dir*") { $env:Path = "$dir;$env:Path" } }
function NoPathDoUsuario($dir) {
  $u = [Environment]::GetEnvironmentVariable('Path', 'User')
  if (-not $u) { $u = '' }
  if ($u -notlike "*$dir*") { [Environment]::SetEnvironmentVariable('Path', ($u.TrimEnd(';') + ";$dir").TrimStart(';'), 'User') }
}

# 1. Node.js 22+: usa o do sistema se servir; senão, cópia oficial só da Koema (nodejs.org, sha256 conferido).
Passo 'Node.js'
$node = $null
if (Tem 'node') { $v = [int](node -p "process.versions.node.split('.')[0]"); if ($v -ge 22) { $node = (Get-Command node).Source } }
$nodeDir = Join-Path $casa 'node'
if (-not $node -and (Test-Path "$nodeDir\node.exe")) { $node = "$nodeDir\node.exe" }
if (-not $node) {
  # parênteses: no PowerShell 5.1 o irm entrega o array JSON como um objeto só e o Where-Object não enumera
  $lts = ((Invoke-RestMethod 'https://nodejs.org/dist/index.json') | Where-Object { $_.lts -and [int]($_.version.TrimStart('v').Split('.')[0]) -ge 22 } | Select-Object -First 1).version
  if (-not $lts) { Pare 'não achei a versão LTS do Node.js em nodejs.org' }
  $nome = "node-$lts-win-x64.zip"; $zip = Join-Path $env:TEMP $nome
  Write-Host "  baixando $nome"
  Invoke-WebRequest "https://nodejs.org/dist/$lts/$nome" -OutFile $zip -UseBasicParsing
  $linha = (Invoke-WebRequest "https://nodejs.org/dist/$lts/SHASUMS256.txt" -UseBasicParsing).Content -split "`n" | Where-Object { $_ -match " $([regex]::Escape($nome))$" } | Select-Object -First 1
  if (-not $linha -or (Get-FileHash $zip -Algorithm SHA256).Hash -ne ($linha -split '\s+')[0].ToUpper()) { Remove-Item $zip; Pare 'o Node.js baixado não bate com o sha256 publicado' }
  $tmp = Join-Path $casa 'node-novo'; Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
  Expand-Archive $zip $tmp; Remove-Item $zip
  Remove-Item $nodeDir -Recurse -Force -ErrorAction SilentlyContinue
  Move-Item (Get-ChildItem $tmp -Directory | Select-Object -First 1).FullName $nodeDir; Remove-Item $tmp -Recurse -Force
  $node = "$nodeDir\node.exe"
}
NoPath (Split-Path $node)
Write-Host "  ok: $(& $node -v)"

# 2. Git: o do sistema, ou o instalador oficial pelo winget só no seu usuário. Sem winget, a Koema vem em zip (rodar de novo atualiza).
Passo 'Git'
foreach ($d in "$env:ProgramFiles\Git\cmd", "$env:LOCALAPPDATA\Programs\Git\cmd") { if (Test-Path "$d\git.exe") { NoPath $d } }
if (-not (Tem 'git') -and (Tem 'winget')) {
  winget install --id Git.Git -e --scope user --silent --accept-package-agreements --accept-source-agreements --disable-interactivity | Out-Null
  foreach ($d in "$env:LOCALAPPDATA\Programs\Git\cmd", "$env:ProgramFiles\Git\cmd") { if (Test-Path "$d\git.exe") { NoPath $d } }
}
$comGit = Tem 'git'
if ($comGit) { Write-Host "  ok: $(git --version)" } else { Write-Host '  sem Git: a Koema vem em zip' }

# 3. Claude Code: instalador oficial da Anthropic, no seu usuário. O login é seu, na primeira tela da Koema.
Passo 'Claude Code'
$bin = Join-Path $HOME '.local\bin'
NoPath $bin
if (-not (Tem 'claude')) { Invoke-RestMethod 'https://claude.ai/install.ps1' | Invoke-Expression; NoPath $bin }
if (-not (Tem 'claude')) { Pare 'o Claude Code não ficou instalado (veja a mensagem acima)' }
NoPathDoUsuario $bin
Write-Host "  ok: $(claude --version)"

# 3b. Antigravity (agy): quem só tem conta Google conversa por ele. Instalador oficial do Google (confere o SHA-512, só no usuário). Falha aqui não para a instalação.
Passo 'Antigravity (conta Google)'
$agy = Join-Path $env:LOCALAPPDATA 'agy\bin'
if (-not (Tem 'agy')) { try { Invoke-RestMethod 'https://antigravity.google/cli/install.ps1' | Invoke-Expression } catch { Write-Host "  não instalou: $_" } }
NoPath $agy
if (Tem 'agy') { NoPathDoUsuario $agy; Write-Host '  ok: para usar a conta Google, digite agy uma vez e entre' } else { Write-Host '  não instalou (siga com a conta Claude ou o modelo grátis)' }


# 4. Pasta de trabalho das conversas por assinatura: fora da home e só sua (o app recusa pasta dentro da home).
$area = Join-Path ($env:SystemDrive + '\') "KoemaArea\$env:USERNAME"
New-Item -ItemType Directory -Force (Join-Path $area 'assinaturas') | Out-Null
icacls $area /inheritance:r /grant "${env:USERNAME}:(OI)(CI)F" /grant '*S-1-5-18:(OI)(CI)F' | Out-Null

# 5. A Koema.
Passo 'Koema'
# Reinstalar por cima: fecha a Koema aberta (servidor node desta pasta), senão o servidor velho segue no ar e o atalho só reabre a tela.
Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like "*$destino*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
# A linha de comando pode vir em outro formato (caminho curto, sem permissão de leitura): fecha também quem escuta na porta da Koema. Caso real 11/12.
$porta = if ($env:KOEMA_UI_PORT) { [int]$env:KOEMA_UI_PORT } else { 3030 }
Get-NetTCPConnection -LocalPort $porta -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $p = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue; if ($p -and $p.ProcessName -eq 'node') { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } }
if ($comGit -and (Test-Path (Join-Path $destino '.git'))) { git -C $destino pull --ff-only }
elseif ($comGit -and -not (Test-Path $destino)) { git clone --depth 1 -b $ramo $fonte $destino }
else {
  $zip = Join-Path $env:TEMP 'koema-oss.zip'; $tmp = Join-Path $env:TEMP 'koema-oss-zip'
  Invoke-WebRequest "https://codeload.github.com/Fabiohfc/koema-oss/zip/refs/heads/$ramo" -OutFile $zip -UseBasicParsing
  Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue; Expand-Archive $zip $tmp; Remove-Item $zip
  New-Item -ItemType Directory -Force $destino | Out-Null
  Copy-Item "$((Get-ChildItem $tmp -Directory | Select-Object -First 1).FullName)\*" $destino -Recurse -Force; Remove-Item $tmp -Recurse -Force
}
$app = Join-Path $destino 'app'
Push-Location $app
$env:ELECTRON_SKIP_BINARY_DOWNLOAD = '1'
$npm = Join-Path (Split-Path $node) 'npm.cmd'
& $npm ci --no-audit --no-fund --loglevel=error
if ($LASTEXITCODE -ne 0) { Pop-Location; Pare 'npm ci falhou (veja o erro acima)' }
& $npm run build:web --silent
if ($LASTEXITCODE -ne 0) { Pop-Location; Pare 'a interface não foi gerada (veja o erro acima)' }
Pop-Location

# 6. Atalhos: abrem a Koema sem janela de terminal; clicar de novo com ela no ar só abre o navegador.
Passo 'Atalhos'
$caminho = "$(Split-Path $node);$bin;" + (($env:Path -split ';' | Where-Object { $_ -like '*Git*' }) -join ';')
$vbs = Join-Path $casa 'Koema.vbs'
@"
Set s = CreateObject("WScript.Shell")
Set e = s.Environment("Process")
e("PATH") = "$caminho;" & e("PATH")
s.CurrentDirectory = "$app"
s.Run """$node"" ""$app\scripts\iniciar.mjs""", 0, False
"@ | Set-Content $vbs -Encoding Unicode
$w = New-Object -ComObject WScript.Shell
foreach ($lnk in (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Koema.lnk'), (Join-Path ([Environment]::GetFolderPath('Programs')) 'Koema.lnk')) {
  $s = $w.CreateShortcut($lnk); $s.TargetPath = "$env:WINDIR\System32\wscript.exe"; $s.Arguments = "`"$vbs`""
  $s.WorkingDirectory = $app; $s.IconLocation = Join-Path $app 'build\icon.ico'; $s.Description = 'Koema'; $s.Save()
}
Write-Host '  ok: Área de Trabalho e Menu Iniciar (para a barra de tarefas: Iniciar > Koema > botão direito > Fixar)'

Passo 'Abrindo a Koema'
if (-not $env:KOEMA_SEM_ABRIR) { Start-Process "$env:WINDIR\System32\wscript.exe" "`"$vbs`"" }
Write-Host "`nPronto. A Koema abriu no navegador: entre com a sua conta Claude ou clique em ""Usar grátis, sem conta""." -ForegroundColor Green
Write-Host 'Das próximas vezes, abra pelo atalho Koema.'
