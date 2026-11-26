#!/bin/sh
# 重启后自查：插件是否真的挂上、注入是否生效。
set -u
H="${DSH_HOME:-$HOME/.dsh}"
echo "== 1) profile =="
python3 - "$H" <<'PY'
import json,sys,os
h=sys.argv[1]
for p in ("desktop",):
    f=os.path.join(h,"profiles",p,"package.json")
    try:
        d=json.load(open(f))
        print(p, d.get("dependencies"), d["dsh"]["profile"]["bundles"])
    except Exception as e:
        print(p,"ERR",e)
PY
echo "== 2) 审计（最近 3 条）=="
tail -3 "$H/dsh-purge-tank/audit.jsonl" 2>/dev/null || echo "没有审计文件 = 插件没加载"
echo "== 3) 提示词档案 =="
ls -l "$H/prompt-inject.md" 2>/dev/null | awk '{print $5" bytes  "$NF}'
echo "== 结论 =="
if grep -q '"event":"plugin-load"' "$H/dsh-purge-tank/audit.jsonl" 2>/dev/null; then
  echo "插件加载过。如果最近一条 plugin-load 的 at 时间晚于上次启动，注入就应已生效。"
else
  echo "插件没有加载记录 → 检查 profile/enabled 配置。"
fi
