#!/bin/sh
# CodeLens 统一入口启停脚本：run.sh start|stop|status|restart
# 一个入口 http://127.0.0.1:8789：
#   /      主工作台（client/dist-client）
#   /evo/  推演工作台（codelens-evolution-workbench/client/dist，/evo/api 反代到 5174）
#   /rsi   RSI 自回归看板（server/public/rsi-dashboard.html）
# 进程：主服务 8789 + 推演后端 5174（同机内部调用，不对外）
# 路径相对脚本自身：仓库放哪都能跑
#
# 2026-12-21（attribution=human，用户要求本机长期可启停）：
#   1) Git Bash / MSYS 没有 setsid —— 旧版直接 `setsid: command not found` 起不来；
#   2) 本机没有 server/dist —— 旧版写死 dist/app.js，停了就再也起不来。
#   现在：有 setsid 用 setsid（脱离终端），没有就普通后台；有 dist 用 dist，
#   没有就 `node --import tsx src/app.ts`；kill 失败回退 taskkill（Windows）。
DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PIDFILE=$DIR/codelens.pid
LOG=$DIR/codelens.log
EVO_DIR=$DIR/codelens-evolution-workbench
EVO_PIDFILE=$DIR/evo.pid
EVO_LOG=$DIR/evo.log
PORT=8789

alive() { [ -n "$1" ] && powershell -NoProfile -Command "if (Get-Process -Id $1 -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }" >/dev/null 2>&1; }
running() { [ -f "$PIDFILE" ] && alive "$(cat $PIDFILE)"; }
evo_running() { [ -f "$EVO_PIDFILE" ] && alive "$(cat $EVO_PIDFILE)"; }

# 端口真实属主：Git Bash 里 `$!` 常是 node 的包装进程，kill 它停不掉服务，
# 必须回读监听套接字的 pid 再记盘，否则 stop 会「成功」但服务还在。
port_pid() {
  powershell -NoProfile -Command "(Get-NetTCPConnection -LocalPort $1 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess" 2>/dev/null | tr -d '\r\n '
}

# 等端口出现并返回属主 pid（最多 $2 秒）
wait_port_pid() {
  i=0
  while [ $i -lt "${2:-30}" ]; do
    p=$(port_pid "$1")
    if [ -n "$p" ] && [ "$p" != "" ]; then echo "$p"; return 0; fi
    i=$((i + 1))
    sleep 1
  done
  return 1
}

# 选入口：优先构建产物，缺失则回退源码 + tsx（本机常态）
entry_for() { [ -f "$1/dist/app.js" ] && echo "dist/app.js" || echo "src/app.ts"; }

# 后台启动：$1=工作目录 $2=入口 $3=日志 $4=pid 文件
start_proc() {
  dir=$1; entry=$2; log=$3; pidfile=$4
  cd "$dir" || return 1
  # 没有 dist 时必须带 tsx 加载器，否则 node 不认 .ts
  if [ "$entry" = "src/app.ts" ]; then flags="--import tsx"; else flags=""; fi
  if command -v setsid >/dev/null 2>&1; then
    setsid node --disable-warning=ExperimentalWarning $flags "$entry" > "$log" 2>&1 < /dev/null &
  else
    # 没有 setsid 时用 nohup：否则 shell 退出会给子进程发 HUP，服务跟着没了。
    nohup node --disable-warning=ExperimentalWarning $flags "$entry" > "$log" 2>&1 < /dev/null &
  fi
  echo $! > "$pidfile"
}

# 停进程：Git Bash 的 kill 对 Windows 原生进程可能「返回成功却没杀掉」，所以按序尽力并确认。
stop_pid() {
  [ -n "$1" ] || return 0
  kill "$1" 2>/dev/null || true
  sleep 1
  if command -v powershell >/dev/null 2>&1; then
    powershell -NoProfile -Command "if (Get-Process -Id $1 -ErrorAction SilentlyContinue) { Stop-Process -Id $1 -Force -ErrorAction SilentlyContinue }" >/dev/null 2>&1 || true
  fi
  taskkill //PID "$1" //F >/dev/null 2>&1 || true
}

wait_health() {
  i=0
  while [ $i -lt 90 ]; do
    code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 2 "http://127.0.0.1:$PORT/api/health" 2>/dev/null)
    if [ "$code" = "200" ]; then return 0; fi
    i=$((i + 1))
    sleep 1
  done
  return 1
}

case "$1" in
  start)
    # 启动前环境自动设置（幂等、尽力而为）：npm/npx shim、git unshallow、清理 symlink 测试残留
    node "$DIR/scripts/env-autosetup.mjs" 2>&1 | sed 's/^/[env-autosetup] /' >>"$LOG" || true
    if running; then echo "main already running pid $(cat $PIDFILE)"; else
      # 端口先查归属：别的入口起的实例还占着 8789 时，直接起新进程只会 EADDRINUSE 后静默退出。
      port_owner=$(port_pid "$PORT")
      if [ -n "$port_owner" ] && [ "$port_owner" != "" ]; then
        echo "错误：端口 $PORT 已被 pid $port_owner 占用（不是本脚本记录的实例）。先确认归属：taskkill //PID $port_owner //F"
        exit 1
      fi
      entry=$(entry_for "$DIR/server")
      start_proc "$DIR/server" "$entry" "$LOG" "$PIDFILE"
      real=$(wait_port_pid "$PORT" 90) || { echo "启动失败：端口 $PORT 90s 未就绪，见 $LOG"; exit 1; }
      echo "$real" > "$PIDFILE"
      echo "main starting pid $real entry $entry"
    fi
    # 首次运行兜底：推演后端未构建时先 tsc 一次
    [ -f "$EVO_DIR/server/dist/app.js" ] || (cd "$EVO_DIR/server" && npx tsc >/dev/null 2>&1)
    [ -f "$EVO_DIR/client/dist/index.html" ] || echo "hint: /evo/ 前端未构建，请执行 cd $EVO_DIR/client && npm install && npm run build"
    if [ -f "$EVO_DIR/server/dist/app.js" ] && ! evo_running; then
      start_proc "$EVO_DIR/server" "dist/app.js" "$EVO_LOG" "$EVO_PIDFILE"
      evo_real=$(wait_port_pid 5174 20) && echo "$evo_real" > "$EVO_PIDFILE"
    fi
    if wait_health; then
      echo "main pid $(cat $PIDFILE 2>/dev/null) · evo api pid $(cat $EVO_PIDFILE 2>/dev/null) · http://127.0.0.1:$PORT ok"
    else
      echo "main pid $(cat $PIDFILE 2>/dev/null) · 健康检查超时，见 $LOG"
      exit 1
    fi
    ;;
  stop)
    # pid 文件可能过期（例如服务是别的入口起的）：停完后端口仍被占就明确报错，
    # 不要打印 stopped 却让下一次 start 静默撞 EADDRINUSE。
    stop_pid "$(cat $PIDFILE 2>/dev/null)"
    stop_pid "$(cat $EVO_PIDFILE 2>/dev/null)"
    rm -f "$PIDFILE" "$EVO_PIDFILE"
    sleep 1
    port_owner=$(port_pid "$PORT")
    if [ -n "$port_owner" ] && [ "$port_owner" != "" ]; then
      echo "warning: 端口 $PORT 仍被 pid $port_owner 占用（不是本脚本记录的进程），请先确认归属再处理"
    fi
    echo stopped
    ;;
  status)
    if running; then echo "main    : running pid $(cat $PIDFILE)"; else echo "main    : stopped"; fi
    curl -s -o /dev/null -w "  /      http %{http_code}\n" http://127.0.0.1:$PORT/
    curl -s -o /dev/null -w "  /evo/  http %{http_code}\n" http://127.0.0.1:$PORT/evo/
    curl -s -o /dev/null -w "  /rsi   http %{http_code}\n" http://127.0.0.1:$PORT/rsi
    curl -s -o /dev/null -w "  /evo/api http %{http_code}\n" http://127.0.0.1:$PORT/evo/api/overview
    if evo_running; then echo "evo api : running pid $(cat $EVO_PIDFILE)"; else echo "evo api : stopped"; fi
    ;;
  restart) sh "$DIR/run.sh" stop; sleep 2; sh "$DIR/run.sh" start ;;
  *) echo "usage: $0 start|stop|status|restart" ;;
esac
