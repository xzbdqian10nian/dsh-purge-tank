#!/bin/sh
# 用能加载原生模块的 node 启动 dsh CLI（macOS / Linux / Windows Git Bash）。
# 背景：macOS 的 ChatGPT.app 自带 node 有 hardened runtime，加载 node-addon-require-builtin
# 会报 "different Team IDs"，所以有候选时优先挑选那个运行时 node。
set -eu
NODE="${DSH_CLI_NODE:-}"
if [ -z "$NODE" ]; then
  for c in \
    /usr/local/bin/node \
    /opt/homebrew/bin/node \
    "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/primary-runtime/dependencies/node/bin/node" \
    "$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node" \
    "$LOCALAPPDATA/Programs/DeepSeek Harness/resources/runtime/bin/node.exe" \
    "$LOCALAPPDATA/Programs/DeepSeek Harness/resources/runtime/primary-runtime/dependencies/node/bin/node.exe" \
    "$PROGRAMFILES/DeepSeek Harness/resources/runtime/bin/node.exe"; do
    if [ -n "$c" ] && [ -x "$c" ]; then NODE="$c"; break; fi
  done
fi
if [ -z "$NODE" ] && command -v node >/dev/null 2>&1; then NODE="$(command -v node)"; fi
[ -n "$NODE" ] || { echo "找不到可用的 node（请安装 Node.js 或设置 DSH_CLI_NODE）" >&2; exit 2; }
BIN="${DSH_CLI_BIN:-$HOME/.local/lib/node_modules/@deepseek-ai/dsh/lib/bin.js}"
if [ ! -f "$BIN" ]; then
  for c in "${APPDATA:-}/npm/node_modules/@deepseek-ai/dsh/lib/bin.js" "$HOME/AppData/Roaming/npm/node_modules/@deepseek-ai/dsh/lib/bin.js" "/usr/local/lib/node_modules/@deepseek-ai/dsh/lib/bin.js" "/opt/homebrew/lib/node_modules/@deepseek-ai/dsh/lib/bin.js"; do
    if [ -f "$c" ]; then BIN="$c"; break; fi
  done
fi
[ -f "$BIN" ] || { echo "找不到 dsh CLI 入口：$BIN" >&2; exit 2; }
exec "$NODE" "$BIN" "$@"
