#!/bin/sh
# CodeLens 进程守护：/api/health 不通 → 调 run.sh restart 拉起（主服务 + 推演后端）。
# 用法：sh scripts/watchdog.sh   （单次检查；可被 cron / minis-scheduled / while 循环周期调用）
#
# 纪律：只探活 + 调 run.sh，不自己 pgrep/kill。
# 旧版盯 8080、按 `pgrep -f 'node dist/app.js'` 全杀：合并入口后主服务与推演后端同为
# `node dist/app.js`，会误杀推演后端；且实际启动命令带 --disable-warning 参数、端口是 8789，
# 旧版永远判「挂了」又杀不掉、再起一个新进程撞端口。统一入口下由 run.sh 单点负责启停。

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
PORT="${PORT:-$(sed -n 's/^PORT=//p' "$ROOT/server/.env" 2>/dev/null | head -1 | tr -d '\r')}"
PORT="${PORT:-8080}"
HEALTH_URL="http://127.0.0.1:${PORT}/api/health"
WLOG="$ROOT/watchdog.log"

if curl -fsS -m 5 "$HEALTH_URL" >/dev/null 2>&1; then
  exit 0
fi

echo "[watchdog] $(date '+%Y-%m-%d %H:%M:%S') health down ($HEALTH_URL) → restart" >> "$WLOG"
if [ "${WATCHDOG_USE_SYSTEMD:-0}" = "1" ] && command -v systemctl >/dev/null 2>&1; then
  # systemd 托管模式：交给 systemd 重启两个 unit（不要再用 run.sh 的 setsid/pid 文件）
  if [ "${WATCHDOG_USER_MODE:-0}" = "1" ]; then
    systemctl --user restart codelens-evo.service codelens-main.service >> "$WLOG" 2>&1
  else
    systemctl restart codelens-evo.service codelens-main.service >> "$WLOG" 2>&1
  fi
else
  sh "$ROOT/run.sh" restart >> "$WLOG" 2>&1
fi
sleep 5
if curl -fsS -m 5 "$HEALTH_URL" >/dev/null 2>&1; then
  echo "[watchdog] $(date '+%Y-%m-%d %H:%M:%S') restarted OK" >> "$WLOG"
  exit 0
fi
echo "[watchdog] $(date '+%Y-%m-%d %H:%M:%S') restart FAILED (see $ROOT/codelens.log / $ROOT/evo.log)" >> "$WLOG"
exit 1
