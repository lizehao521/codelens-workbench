#!/bin/sh
# CodeLens 推演工作台 启停脚本（独立开发调试用）：run.sh start|stop|status
# 注意：已合并进统一入口 —— 在主仓库根目录 `sh run.sh start`，主服务 8789 同时托管 /evo/ 与 /evo/api。
# 只有单独调推演前端（5173 dev server）时才需要本脚本。
# 后端 API :5174（node dist/app.js）+ 前端 :5173（vite dev，/api 代理到 5174）
DIR=/var/minis/workspace/codelens-workbench/codelens-evolution-workbench
API_PID=$DIR/api.pid
WEB_PID=$DIR/web.pid
LOG_API=$DIR/api.log
LOG_WEB=$DIR/web.log

api_running() { [ -f "$API_PID" ] && kill -0 "$(cat $API_PID)" 2>/dev/null; }
web_running() { [ -f "$WEB_PID" ] && kill -0 "$(cat $WEB_PID)" 2>/dev/null; }

case "$1" in
  start)
    if ! api_running; then
      cd "$DIR/server" || exit 1
      [ -f dist/app.js ] || npx tsc || exit 1
      setsid node dist/app.js > "$LOG_API" 2>&1 < /dev/null &
      echo $! > "$API_PID"
    fi
    if ! web_running; then
      cd "$DIR/client" || exit 1
      setsid npx vite --host 127.0.0.1 --port 5173 > "$LOG_WEB" 2>&1 < /dev/null &
      echo $! > "$WEB_PID"
    fi
    sleep 3
    echo "api pid $(cat $API_PID 2>/dev/null) · web pid $(cat $WEB_PID 2>/dev/null)"
    ;;
  stop)
    api_running && kill "$(cat $API_PID)" 2>/dev/null
    web_running && kill "$(cat $WEB_PID)" 2>/dev/null
    pkill -f 'codelens-evolution-workbench/client/node_modules/.bin/vite' 2>/dev/null
    rm -f "$API_PID" "$WEB_PID"
    echo stopped
    ;;
  status)
    printf 'api  : %s (%s)\n' "$(api_running && echo running || echo stopped)" "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:5174/api/overview)"
    printf 'web  : %s (%s)\n' "$(web_running && echo running || echo stopped)" "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:5173/)"
    ;;
  *) echo "usage: $0 start|stop|status" ;;
esac
