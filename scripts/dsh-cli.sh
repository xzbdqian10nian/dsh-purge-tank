#!/bin/sh
# 用能加载原生模块的 node 启动 dsh CLI。
# 背景：ChatGPT.app 自带的 node 有 hardened runtime，加载 node-addon-require-builtin 会报
#       "different Team IDs"，所以这里优先挑选非 ChatGPT.app 的 node。
set -eu
NODE="${DSH_CLI_NODE:-}"
if [ -z "$NODE" ]; then
  for c in \
    /usr/local/bin/node \
    /opt/homebrew/bin/node \
    "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/primary-runtime/dependencies/node/bin/node" \
    "$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node"; do
    if [ -x "$c" ]; then NODE="$c"; break; fi
  done
fi
[ -n "$NODE" ] || { echo "找不到可用的 node（请安装 /usr/local/bin/node 或设置 DSH_CLI_NODE）" >&2; exit 2; }
BIN="${DSH_CLI_BIN:-$HOME/.local/lib/node_modules/@deepseek-ai/dsh/lib/bin.js}"
[ -f "$BIN" ] || { echo "找不到 dsh CLI 入口：$BIN" >&2; exit 2; }
exec "$NODE" "$BIN" "$@"
