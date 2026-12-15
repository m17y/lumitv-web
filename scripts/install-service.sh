#!/usr/bin/env bash
# 把 LumiTV Web 装成 macOS 登录自启的服务（launchd）
#
#   ./scripts/install-service.sh          # 安装并立即启动
#   ./scripts/install-service.sh --remove # 卸载
#
# 说明：launchd 不会读 shell 的 PATH，所以脚本会把当前 node 的绝对路径写进 plist。
# 用 nvm 换了 Node 版本后，重新跑一次本脚本即可。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LABEL="com.lumitv.web"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
NODE_BIN="${NODE_BIN:-$(command -v node || true)}"
PORT="${LUMITV_PORT:-7023}"

if [ "${1:-}" = "--remove" ]; then
  launchctl unload "$PLIST" 2>/dev/null || true
  rm -f "$PLIST"
  echo "已卸载 $LABEL"
  exit 0
fi

if [ -z "$NODE_BIN" ]; then
  echo "找不到 node，请设置 NODE_BIN=/path/to/node" >&2
  exit 1
fi

mkdir -p "$HOME/Library/LaunchAgents" "$ROOT/logs"

sed -e "s|__NODE_BIN__|$NODE_BIN|g" \
    -e "s|__ROOT__|$ROOT|g" \
    -e "s|__PORT__|$PORT|g" \
    "$ROOT/scripts/com.lumitv.web.plist.tpl" > "$PLIST"

launchctl unload "$PLIST" 2>/dev/null || true
launchctl load "$PLIST"

echo "已安装 → $PLIST"
echo "node:   $NODE_BIN"
echo "端口:   $PORT"
echo "日志:   $ROOT/logs/lumitv.log"
echo "停止:   launchctl unload $PLIST"
