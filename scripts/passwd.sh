#!/usr/bin/env bash
# 访问密码管理（命令行版，服务器上没浏览器时用）
#
#   ./scripts/passwd.sh status                  # 看开关状态
#   ./scripts/passwd.sh on                      # 开启访问密码（需已有密码）
#   ./scripts/passwd.sh off <当前密码>           # 关闭访问密码
#   ./scripts/passwd.sh set <新密码>             # 设置/修改密码（已有密码时加当前密码）
#   ./scripts/passwd.sh set <新密码> <当前密码>
#
# 服务地址可用 LUMITV_URL 覆盖，默认 http://127.0.0.1:7023
set -euo pipefail

BASE="${LUMITV_URL:-http://127.0.0.1:${LUMITV_PORT:-7023}}"

need() {
  command -v "$1" >/dev/null 2>&1 || { echo "缺少 $1" >&2; exit 1; }
}
need curl

json() { python3 -c 'import sys,json;d=json.load(sys.stdin);print(d.get("message") or d.get("code"))' 2>/dev/null || echo '解析失败'; }

case "${1:-}" in
  status)
    curl -s "$BASE/api/settings/security" | python3 -c '
import sys, json
d = json.load(sys.stdin).get("data") or {}
enabled = d.get("enabled", True)
print("访问密码：" + ("已开启" if enabled else "已关闭"))
print("是否设置过密码：" + ("是" if d.get("hasPassword") else "否"))
'
    ;;
  off)
    CUR="${2:-}"
    if [ -z "$CUR" ]; then echo "用法: $0 off <当前密码>" >&2; exit 2; fi
    curl -s -X POST "$BASE/api/settings/security" -H 'content-type: application/json' \
      -d "{\"enabled\":false,\"currentPassword\":\"$CUR\"}" | json
    ;;
  on)
    curl -s -X POST "$BASE/api/settings/security" -H 'content-type: application/json' \
      -d '{"enabled":true}' | json
    ;;
  set)
    NEW="${2:-}"; CUR="${3:-}"
    if [ -z "$NEW" ]; then echo "用法: $0 set <新密码> [当前密码]" >&2; exit 2; fi
    BODY="{\"password\":\"$NEW\""
    [ -n "$CUR" ] && BODY="$BODY,\"currentPassword\":\"$CUR\""
    BODY="$BODY}"
    curl -s -X POST "$BASE/api/settings/security" -H 'content-type: application/json' -d "$BODY" | json
    ;;
  *)
    echo "用法: $0 status|on|off <当前密码>|set <新密码> [当前密码]" >&2
    exit 2
    ;;
esac
