# 使用可用 Node 启动 DSH CLI（Windows PowerShell / pwsh 等价物）。
# 优先 DSH_CLI_NODE；其次系统 node；再尝试 DeepSeek Harness Desktop 安装目录与 ~/.dsh 运行时。
$ErrorActionPreference = 'Stop'

function Find-Node {
  $candidates = @()
  if ($env:DSH_CLI_NODE) { $candidates += $env:DSH_CLI_NODE }
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd) { $candidates += $cmd.Source }
  $local = $env:LOCALAPPDATA
  $pf = $env:ProgramFiles
  if ($local) {
    $candidates += (Join-Path $local 'Programs\DeepSeek Harness\resources\runtime\primary-runtime\dependencies\node\bin\node.exe')
  }
  if ($pf) { $candidates += (Join-Path $pf 'DeepSeek Harness\resources\runtime\primary-runtime\dependencies\node\bin\node.exe') }
  if ($env:DSH_HOME) {
    $candidates += (Join-Path $env:DSH_HOME 'dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe')
  }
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
  # 最后尝试 node.exe 命令名，交给系统 PATH
  $node = Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -ErrorAction SilentlyContinue
}
if (-not $node) {
  Write-Error '找不到可用的 Node：请安装 Node.js 或设置 DSH_CLI_NODE'
  exit 2
}

$bin = $env:DSH_CLI_BIN
if (-not $bin) {
  $homeDir = if ($env:USERPROFILE) { $env:USERPROFILE } elseif ($HOME) { $HOME } else { '' }
  $candidate = Join-Path $homeDir '.local\lib\node_modules\@deepseek-ai\dsh\lib\bin.js'
  if (Test-Path -LiteralPath $candidate) { $bin = $candidate }
}
if (-not $bin) {
  $candidate = Join-Path $env:APPDATA 'npm\node_modules\@deepseek-ai\dsh\lib\bin.js'
  if (Test-Path -LiteralPath $candidate) { $bin = $candidate }
}
if (-not $bin -or -not (Test-Path -LiteralPath $bin)) {
  Write-Error "找不到 dsh CLI 入口：$bin"
  exit 2
}

& $node $bin @args
exit $LASTEXITCODE
