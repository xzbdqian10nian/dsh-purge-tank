#!/usr/bin/env pwsh
# dsh-purge-tank Windows one-click installer.
# Usage: powershell -ExecutionPolicy Bypass -File .\scripts\install-windows.ps1
# The package folder must contain package.json, lib/, client.js, etc. (this repository).
$ErrorActionPreference = 'Stop'

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$PackageRoot = Split-Path -Parent $ScriptDir
$PkgName = 'dsh-purge-tank'

function Find-Node {
  $candidates = @()
  if ($env:DSH_CLI_NODE) { $candidates += $env:DSH_CLI_NODE }
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd) { $candidates += $cmd.Source }
  $local = $env:LOCALAPPDATA
  $pf = $env:ProgramFiles
  $pf86 = ${env:ProgramFiles(x86)}
  if ($local) {
    $candidates += (Join-Path $local 'Programs\DeepSeek Harness\resources\runtime\primary-runtime\dependencies\node\bin\node.exe')
  }
  if ($pf) { $candidates += (Join-Path $pf 'DeepSeek Harness\resources\runtime\primary-runtime\dependencies\node\bin\node.exe') }
  if ($pf86) { $candidates += (Join-Path $pf86 'DeepSeek Harness\resources\runtime\primary-runtime\dependencies\node\bin\node.exe') }
  if ($HOME) {
    $candidates += (Join-Path $HOME '.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe')
  }
  foreach ($c in $candidates) {
    if ($c -and (Test-Path -LiteralPath $c -PathType Leaf)) { return $c }
  }
  return $null
}

$node = Find-Node
if (-not $node) {
  Write-Host '未找到 Node.js。' -ForegroundColor Red
  Write-Host '请先安装 Node.js 22+ 或 DeepSeek Harness Desktop（其运行时自带 node.exe），然后重新运行本脚本。'
  exit 2
}
Write-Host "使用 Node: $node"

$pkgJsonPath = Join-Path $PackageRoot 'package.json'
if (-not (Test-Path -LiteralPath $pkgJsonPath)) {
  Write-Host "找不到包清单：$pkgJsonPath" -ForegroundColor Red
  Write-Host '请先在压缩包解压目录内、scripts 文件夹旁运行本脚本。'
  exit 2
}

$homeDir = if ($env:DSH_HOME -and $env:DSH_HOME.Trim()) { $env:DSH_HOME } elseif ($env:USERPROFILE) { Join-Path $env:USERPROFILE '.dsh' } else { Join-Path $HOME '.dsh' }
$profileDir = Join-Path $homeDir 'profiles\desktop'
if (-not (Test-Path -LiteralPath $profileDir)) {
  Write-Host "未找到 DSH desktop profile：$profileDir" -ForegroundColor Red
  Write-Host '请先启动一次 DeepSeek Harness Desktop 并完成初始化，然后关闭它再运行本脚本。'
  exit 2
}

# Ensure DeepSeek Harness is fully quit.
$image = 'DeepSeek Harness.exe'
$running = Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue
if ($running) {
  Write-Host '检测到 DeepSeek Harness 正在运行，请先完全退出（包括系统托盘）后重新运行本脚本。' -ForegroundColor Red
  exit 2
}

# 1. Copy package into profile node_modules
$modulesDir = Join-Path $profileDir 'node_modules'
$targetDir = Join-Path $modulesDir $PkgName
New-Item -ItemType Directory -Force -Path $modulesDir | Out-Null
if (Test-Path -LiteralPath $targetDir) {
  $backup = Join-Path $profileDir ("dsh-purge-tank-backup-" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
  Write-Host "备份旧版本 -> $backup"
  Move-Item -LiteralPath $targetDir -Destination $backup
}
$staging = Join-Path $profileDir (".dsh-purge-tank-stage-" + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $staging | Out-Null
try {
  foreach ($entry in @('package.json','lib','client.js','locale','icon.svg','prompts','bin','scripts','cordis.patch.yml','README.md','CHANGELOG.md','NOTICE','LICENSE','docs','examples')) {
    $src = Join-Path $PackageRoot $entry
    if (Test-Path -LiteralPath $src) {
      Copy-Item -LiteralPath $src -Destination $staging -Recurse -Force
    }
  }
  Move-Item -LiteralPath $staging -Destination $targetDir
  Write-Host "已安装文件到：$targetDir"
} catch {
  if (Test-Path -LiteralPath $staging) { Remove-Item -Recurse -Force -LiteralPath $staging -ErrorAction SilentlyContinue }
  throw
}

# 2. Register dependency + bundle in profile package.json
$profilePkgPath = Join-Path $profileDir 'package.json'
$backupPkg = "$profilePkgPath.bak-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
Copy-Item -LiteralPath $profilePkgPath -Destination $backupPkg -Force
$pkg = Get-Content -LiteralPath $profilePkgPath -Raw | ConvertFrom-Json
if (-not $pkg.PSObject.Properties['dependencies']) { $pkg | Add-Member -NotePropertyName dependencies -NotePropertyValue ([pscustomobject]@{}) -Force }
$pkg.dependencies | Add-Member -NotePropertyName $PkgName -NotePropertyValue ('file:' + $PackageRoot.Replace('\','/')) -Force
if (-not $pkg.PSObject.Properties['dsh']) { $pkg | Add-Member -NotePropertyName dsh -NotePropertyValue ([pscustomobject]@{}) -Force }
if (-not $pkg.dsh.PSObject.Properties['profile']) { $pkg.dsh | Add-Member -NotePropertyName profile -NotePropertyValue ([pscustomobject]@{}) -Force }
$bundles = @($pkg.dsh.profile.bundles | Where-Object { $_ -ne $PkgName })
if (-not ($bundles -contains '@deepseek-ai/dsh-web-app')) { $bundles = @('@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app','@deepseek-ai/dsh-desktop-host') + $bundles }
$bundles = @($bundles | Select-Object -Unique)
$bundles += $PkgName
$pkg.dsh.profile | Add-Member -NotePropertyName bundles -NotePropertyValue @($bundles) -Force
$json = $pkg | ConvertTo-Json -Depth 20
Set-Content -LiteralPath $profilePkgPath -Value $json -Encoding UTF8

# 3. Add explicit enable override to cordis.patch.yml (keep existing content).
$patchPath = Join-Path $profileDir 'cordis.patch.yml'
if (-not (Test-Path -LiteralPath $patchPath)) { Set-Content -LiteralPath $patchPath -Value "# dsh profile patch`n" -Encoding UTF8 }
$patchBackup = "$patchPath.bak-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
Copy-Item -LiteralPath $patchPath -Destination $patchBackup -Force
$patchRaw = Get-Content -LiteralPath $patchPath -Raw
if (-not ($patchRaw -match '(?m)^\s*-\s*id:\s*dsh-purge-tank\s*$')) {
  $append = @"

# dsh-purge-tank: enable the desktop plugin (per-conversation switch defaults to off)
- id: dsh-purge-tank
  config:
    enabled: true
    injectPrompt: true
    anchor: true
    stripIdentity: true
"@
  Add-Content -LiteralPath $patchPath -Value $append -Encoding UTF8
} else {
  Write-Host 'cordis.patch.yml 已包含 dsh-purge-tank 配置，保留现有设置。'
}
Write-Host "已备份 profile：$backupPkg / $patchBackup"
Write-Host '安装完成。请重启 DeepSeek Harness Desktop。'
Write-Host '每对话开关默认关闭；打开任意对话的顶部 Purge Tank 按钮或在「设置 → Purge Tank 注入」中开启。'
