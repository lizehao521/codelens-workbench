#!/bin/sh
# CodeLens 进程守护：/api/health 不通 → 清残留 → 重启 node dist/app.js
# 用法：sh scripts/watchdog.sh   （单次检查；可被 cron/minis-scheduled 周期调用）
# 守护循环：while true; do sh scripts/watchdog.sh; sleep 30; done

ROOT="/var/minis/workspace/codelens-workbench"
SERVER="$ROOT/server"
LOG="/tmp/codelens.log"
WLOG="/tmp/codelens-watchdog.log"

if curl -fsS -m 5 http://127.0.0.1:8080/api/health >/dev/null 2>&1; then
  exit 0
fi

echo "[watchdog] $(date '+%Y-%m-%d %H:%M:%S') health down → restart" >> "$WLOG"
for pid in $(pgrep -f 'node dist/app\.js$' 2>/dev/null); do
  kill "$pid" 2>/dev/null
done
sleep 1
cd "$SERVER" || exit 1
setsid nohup node dist/app.js > "$LOG" 2>&1 < /dev/null &
sleep 5
if curl -fsS -m 5 http://127.0.0.1:8080/api/health >/dev/null 2>&1; then
  echo "[watchdog] $(date '+%Y-%m-%d %H:%M:%S') restarted OK" >> "$WLOG"
else
  echo "[watchdog] $(date '+%Y-%m-%d %H:%M:%S') restart FAILED (see $LOG)" >> "$WLOG"
fi
