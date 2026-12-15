#!/usr/bin/env bash
# LumiTV Web · 宿主机原生运行（不依赖 Docker）
#
#   ./scripts/serve.sh start|stop|restart|status|logs
#
# 环境变量（可用 .env 覆盖，见 scripts/serve.sh 顶部默认值）：
#   PORT=7023  HOST=0.0.0.0  DATA_DIR=<repo>/data  SITE_NAME=LumiTV
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PID_FILE="$ROOT/logs/lumitv.pid"
LOG_FILE="$ROOT/logs/lumitv.log"
NODE_BIN="${NODE_BIN:-$(command -v node || true)}"

if [ -z "$NODE_BIN" ]; then
  echo "找不到 node，请先安装 Node.js >= 20.11，或设置 NODE_BIN=/path/to/node" >&2
  exit 1
fi

mkdir -p "$ROOT/logs" "$ROOT/data"

# .env 只是可选的覆盖，不引入依赖
if [ -f "$ROOT/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$ROOT/.env"
  set +a
fi

export PORT="${LUMITV_PORT:-7023}"
export HOST="${LUMITV_HOST:-0.0.0.0}"
export DATA_DIR="${DATA_DIR:-$ROOT/data}"
export SITE_NAME="${SITE_NAME:-LumiTV}"
export TZ="${TZ:-Asia/Shanghai}"

is_running() {
  [ -f "$PID_FILE" ] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null
}

start() {
  if is_running; then
    echo "已在运行，PID $(cat "$PID_FILE")"
    return 0
  fi
  cd "$ROOT/server"
  nohup "$NODE_BIN" src/server.js >> "$LOG_FILE" 2>&1 &
  echo $! > "$PID_FILE"
  sleep 2
  if is_running; then
    echo "已启动 PID $(cat "$PID_FILE") → http://localhost:$PORT"
  else
    echo "启动失败，看日志：tail -50 $LOG_FILE" >&2
    return 1
  fi
}

stop() {
  if is_running; then
    kill "$(cat "$PID_FILE")" 2>/dev/null || true
    sleep 1
    kill -9 "$(cat "$PID_FILE")" 2>/dev/null || true
    rm -f "$PID_FILE"
    echo "已停止"
  else
    echo "没有在运行"
  fi
}

status() {
  if is_running; then
    echo "运行中 PID $(cat "$PID_FILE") → http://localhost:${PORT}（局域网 http://$(ipconfig getifaddr en0 2>/dev/null || echo '<本机IP>'):${PORT}）"
  else
    echo "未运行"
  fi
}

case "${1:-}" in
  start)   start ;;
  stop)    stop ;;
  restart) stop; start ;;
  status)  status ;;
  logs)    tail -n 100 -f "$LOG_FILE" ;;
  *) echo "用法: $0 start|stop|restart|status|logs" >&2; exit 2 ;;
esac
