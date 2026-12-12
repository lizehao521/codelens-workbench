#!/usr/bin/env bash
set -euo pipefail
PORT=${PORT:-8080}
PID_FILE="/var/run/codelens.pid"
# 端口预检
lsof -ti:$PORT 2>/dev/null | xargs -r kill -9 2>/dev/null || true
# 构建哈希已在 npm run build 时生成
# 启动
cd /var/minis/workspace/codelens-workbench/server
exec node --disable-warning=ExperimentalWarning dist/app.js &
echo $! > "$PID_FILE"
# 捕获信号优雅关闭
trap 'kill $! 2>/dev/null; rm -f "$PID_FILE"; exit 0' SIGTERM SIGINT
wait