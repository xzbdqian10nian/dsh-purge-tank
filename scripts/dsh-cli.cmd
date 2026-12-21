@echo off
rem Windows cmd.exe launcher for DSH CLI. Prefer DSH_CLI_NODE, then node on PATH,
rem then the Node bundled with DeepSeek Harness Desktop.
setlocal enabledelayedexpansion
set "NODE=%DSH_CLI_NODE%"
if not defined NODE (
  for %%I in (node.exe) do if not "%%~$PATH:I"=="" set "NODE=%%~$PATH:I"
)
if not defined NODE (
  if defined LOCALAPPDATA (
    for %%P in (
      "%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\runtime\primary-runtime\dependencies\node\bin\node.exe"
      "%LOCALAPPDATA%\Programs\deepseek-harness\resources\runtime\primary-runtime\dependencies\node\bin\node.exe"
    ) do if exist %%~P if not defined NODE set "NODE=%%~P"
  )
)
if not defined NODE (
  if defined ProgramFiles (
    if exist "%ProgramFiles%\DeepSeek Harness\resources\runtime\primary-runtime\dependencies\node\bin\node.exe" set "NODE=%ProgramFiles%\DeepSeek Harness\resources\runtime\primary-runtime\dependencies\node\bin\node.exe"
  )
)
if not defined NODE (
  echo The compatible Node executable was not found. Install Node.js or set DSH_CLI_NODE. 1>&2
  exit /b 2
)

set "BIN=%DSH_CLI_BIN%"
if not defined BIN (
  if exist "%USERPROFILE%\.local\lib\node_modules\@deepseek-ai\dsh\lib\bin.js" set "BIN=%USERPROFILE%\.local\lib\node_modules\@deepseek-ai\dsh\lib\bin.js"
)
if not defined BIN (
  if exist "%APPDATA%\npm\node_modules\@deepseek-ai\dsh\lib\bin.js" set "BIN=%APPDATA%\npm\node_modules\@deepseek-ai\dsh\lib\bin.js"
)
if not exist "%BIN%" (
  echo DSH CLI entry not found: %BIN% 1>&2
  exit /b 2
)
"%NODE%" "%BIN%" %*
exit /b %ERRORLEVEL%
