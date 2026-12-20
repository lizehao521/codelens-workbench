#!/bin/sh
# CodeLens 统一入口启停脚本：run.sh start|stop|status|restart
# 一个入口 http://127.0.0.1:8789：
#   /      主工作台（client/dist-client）
#   /evo/  推演工作台（codelens-evolution-workbench/client/dist，/evo/api 反代到 5174）
#   /rsi   RSI 自回归看板（server/public/rsi-dashboard.html）
# 进程：主服务 8789 + 推演后端 5174（同机内部调用，不对外）
# 路径相对脚本自身：仓库放哪都能跑
DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PIDFILE=$DIR/codelens.pid
LOG=$DIR/codelens.log
EVO_DIR=$DIR/codelens-evolution-workbench
EVO_PIDFILE=$DIR/evo.pid
EVO_LOG=$DIR/evo.log

running() { [ -f "$PIDFILE" ] && kill -0 "$(cat $PIDFILE)" 2>/dev/null; }
evo_running() { [ -f "$EVO_PIDFILE" ] && kill -0 "$(cat $EVO_PIDFILE)" 2>/dev/null; }

case "$1" in
  start)
    if running; then echo "main already running pid $(cat $PIDFILE)"; else
      cd "$DIR/server" || exit 1
      setsid node --disable-warning=ExperimentalWarning dist/app.js > "$LOG" 2>&1 < /dev/null &
      echo $! > "$PIDFILE"
    fi
    # 首次运行兜底：推演后端未构建时先 tsc 一次
    [ -f "$EVO_DIR/server/dist/app.js" ] || (cd "$EVO_DIR/server" && npx tsc >/dev/null 2>&1)
    [ -f "$EVO_DIR/client/dist/index.html" ] || echo "hint: /evo/ 前端未构建，请执行 cd $EVO_DIR/client && npm install && npm run build"
    if [ -f "$EVO_DIR/server/dist/app.js" ] && ! evo_running; then
      cd "$EVO_DIR/server" || exit 1
      setsid node --disable-warning=ExperimentalWarning dist/app.js > "$EVO_LOG" 2>&1 < /dev/null &
      echo $! > "$EVO_PIDFILE"
    fi
    sleep 4
    echo "main pid $(cat $PIDFILE 2>/dev/null) · evo api pid $(cat $EVO_PIDFILE 2>/dev/null)"
    ;;
  stop)
    running && kill "$(cat $PIDFILE)" 2>/dev/null
    evo_running && kill "$(cat $EVO_PIDFILE)" 2>/dev/null
    rm -f "$PIDFILE" "$EVO_PIDFILE"
    echo stopped
    ;;
  status)
    if running; then echo "main    : running pid $(cat $PIDFILE)"; else echo "main    : stopped"; fi
    curl -s -o /dev/null -w "  /      http %{http_code}\n" http://127.0.0.1:8789/
    curl -s -o /dev/null -w "  /evo/  http %{http_code}\n" http://127.0.0.1:8789/evo/
    curl -s -o /dev/null -w "  /rsi   http %{http_code}\n" http://127.0.0.1:8789/rsi
    curl -s -o /dev/null -w "  /evo/api http %{http_code}\n" http://127.0.0.1:8789/evo/api/overview
    if evo_running; then echo "evo api : running pid $(cat $EVO_PIDFILE)"; else echo "evo api : stopped"; fi
    ;;
  restart) sh "$DIR/run.sh" stop; sleep 1; sh "$DIR/run.sh" start ;;
  *) echo "usage: $0 start|stop|status|restart" ;;
esac
