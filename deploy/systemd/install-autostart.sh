#!/bin/sh
# CodeLens 开机自启安装器（Linux + systemd）
#
# 做四件事：
#   1. 检查 Node ≥ 22.5；缺构建产物时按 --build 自动 npm ci + build；
#   2. server/.env 不存在时按本机路径生成（含随机 AGENT_APPROVAL_SECRET，0600）；
#   3. 写入并启用三个 unit：codelens-evo.service（推演后端 :5174）、
#      codelens-main.service（单入口 :8789）、codelens-watchdog.timer（探活自愈，每 2 分钟）；
#   4. 打印状态与访问地址。
#
# 用法：
#   sudo sh deploy/systemd/install-autostart.sh            # 系统级（推荐，开机即起）
#   sh deploy/systemd/install-autostart.sh --user          # 用户级（无需 root，需 linger 才能开机即起）
#   sh deploy/systemd/install-autostart.sh --dry-run       # 只打印将写入的 unit，不落盘
#   sh deploy/systemd/install-autostart.sh --build         # 先安装依赖并构建前后端
#   sudo sh deploy/systemd/install-autostart.sh --uninstall
set -eu

REPO=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
NODE=$(command -v node || true)
MODE=system
DRY=0
BUILD=0
UNINSTALL=0
for arg in "$@"; do
  case "$arg" in
    --user) MODE=user ;;
    --dry-run) DRY=1 ;;
    --build) BUILD=1 ;;
    --uninstall) UNINSTALL=1 ;;
    *) echo "未知参数：$arg"; exit 2 ;;
  esac
done

if [ "$MODE" = "user" ]; then
  UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
  RUN_USER=$(id -un)
  SYSTEMCTL="systemctl --user"
  WANTED="default.target"
  USER_LINE=""
else
  UNIT_DIR=/etc/systemd/system
  RUN_USER=${SUDO_USER:-$(id -un)}
  SYSTEMCTL="systemctl"
  WANTED="multi-user.target"
  if [ "$DRY" = "0" ] && [ "$(id -u)" != "0" ]; then
    echo "系统级安装需要 root：请用 sudo，或加 --user 装成用户级服务。" >&2
    exit 1
  fi
  USER_LINE="User=$RUN_USER"
fi

if [ "$UNINSTALL" = "1" ]; then
  for u in codelens-main.service codelens-evo.service codelens-watchdog.timer codelens-watchdog.service; do
    $SYSTEMCTL disable --now "$u" 2>/dev/null || true
    rm -f "$UNIT_DIR/$u"
  done
  $SYSTEMCTL daemon-reload 2>/dev/null || true
  echo "已卸载 CodeLens 自启（unit 已删除；数据目录未动）。"
  exit 0
fi

# ── 1. Node 版本 ─────────────────────────────────────────────
if [ -z "$NODE" ]; then
  echo "找不到 node。请先安装 Node.js ≥ 22.5（推荐 22 LTS）。" >&2
  exit 1
fi
NODE_MAJOR=$("$NODE" -p "process.versions.node.split('.')[0]")
NODE_MINOR=$("$NODE" -p "process.versions.node.split('.')[1]")
if [ "$NODE_MAJOR" -lt 22 ] || { [ "$NODE_MAJOR" -eq 22 ] && [ "$NODE_MINOR" -lt 5 ]; }; then
  echo "Node $(node -v) 太旧：需要 ≥ 22.5（内置 node:sqlite）。" >&2
  exit 1
fi

# ── 2. 构建产物（缺失时提示或按 --build 构建） ───────────────
need_build=0
[ -f "$REPO/server/dist/app.js" ] || need_build=1
[ -f "$REPO/server/dist-client/index.html" ] || need_build=1
[ -f "$REPO/codelens-evolution-workbench/server/dist/app.js" ] || need_build=1
[ -f "$REPO/codelens-evolution-workbench/client/dist/index.html" ] || need_build=1

if [ "$BUILD" = "1" ]; then
  echo "== 构建 CodeLens（npm ci + build）=="
  (cd "$REPO/server" && npm ci --no-audit --no-fund && npm run build)
  (cd "$REPO/client" && npm ci --no-audit --no-fund && npm run build)
  (cd "$REPO" && node scripts/prepare-dist.mjs)
  (cd "$REPO/codelens-evolution-workbench/server" && npm ci --no-audit --no-fund && npx tsc)
  (cd "$REPO/codelens-evolution-workbench/client" && npm ci --no-audit --no-fund && npm run build)
  need_build=0
elif [ "$need_build" = "1" ]; then
  echo "缺少构建产物。请先执行一次：" >&2
  echo "  sh deploy/systemd/install-autostart.sh --build" >&2
  echo "（或手工：server/client/推演 各自 npm ci && npm run build，再 node scripts/prepare-dist.mjs）" >&2
  exit 1
fi

# ── 3. server/.env（不存在则生成） ───────────────────────────
ENV_FILE="$REPO/server/.env"
if [ ! -f "$ENV_FILE" ]; then
  SECRET=$("$NODE" -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
  if [ "$DRY" = "1" ]; then
    echo "[dry-run] 将生成 $ENV_FILE（PORT=8789 HOST=127.0.0.1 + 随机审批密钥）"
  else
    mkdir -p "$REPO/data" "$REPO/workspace"
    cat > "$ENV_FILE" <<EOF
# 由 deploy/systemd/install-autostart.sh 生成（$RUN_USER 可读）
PORT=8789
HOST=127.0.0.1
NODE_ENV=production
CLIENT_DIST_DIR=$REPO/server/dist-client
AGENT_DB_PATH=$REPO/data/codelens.db
SANDBOX_ROOT=$REPO/workspace
CHECKPOINT_ENABLED=true
AGENT_APPROVAL_SECRET=$SECRET
LLM_SERVER_API_KEY=
TRIAL_MODE_ENABLED=false
EOF
    chmod 600 "$ENV_FILE"
    echo "已生成 $ENV_FILE"
  fi
fi

# ── 4. unit 内容 ─────────────────────────────────────────────
EVO_UNIT="[Unit]
Description=CodeLens Evolution Workbench API (:5174, 仅本机反代用)
After=network.target

[Service]
Type=simple
$USER_LINE
WorkingDirectory=$REPO/codelens-evolution-workbench/server
ExecStart=$NODE --disable-warning=ExperimentalWarning dist/app.js
Restart=always
RestartSec=3
NoNewPrivileges=true
StandardOutput=append:$REPO/evo.log
StandardError=append:$REPO/evo.log

[Install]
WantedBy=$WANTED
"

MAIN_UNIT="[Unit]
Description=CodeLens Agent Workbench 单入口 (:8789 / /evo/ / /rsi)
After=network.target codelens-evo.service
Wants=codelens-evo.service

[Service]
Type=simple
$USER_LINE
WorkingDirectory=$REPO/server
ExecStart=$NODE --disable-warning=ExperimentalWarning dist/app.js
Restart=always
RestartSec=3
TimeoutStopSec=20
KillMode=mixed
NoNewPrivileges=true
StandardOutput=append:$REPO/codelens.log
StandardError=append:$REPO/codelens.log

[Install]
WantedBy=$WANTED
"

WATCHDOG_SERVICE="[Unit]
Description=CodeLens health watchdog (探活失败则 systemctl restart)

[Service]
Type=oneshot
$([ "$MODE" = "user" ] && echo "Environment=WATCHDOG_USER_MODE=1" || echo "# system 级以 root 运行，才有 systemctl restart 权限")
Environment=WATCHDOG_USE_SYSTEMD=1
ExecStart=/bin/sh $REPO/scripts/watchdog.sh
"

WATCHDOG_TIMER="[Unit]
Description=CodeLens health watchdog timer (每 2 分钟探活一次)

[Timer]
OnBootSec=2min
OnUnitActiveSec=2min
Unit=codelens-watchdog.service

[Install]
WantedBy=timers.target
"

if [ "$DRY" = "1" ]; then
  echo "===== $UNIT_DIR/codelens-evo.service ====="; echo "$EVO_UNIT"
  echo "===== $UNIT_DIR/codelens-main.service ====="; echo "$MAIN_UNIT"
  echo "===== $UNIT_DIR/codelens-watchdog.service ====="; echo "$WATCHDOG_SERVICE"
  echo "===== $UNIT_DIR/codelens-watchdog.timer ====="; echo "$WATCHDOG_TIMER"
  exit 0
fi

mkdir -p "$UNIT_DIR"
printf '%s' "$EVO_UNIT" > "$UNIT_DIR/codelens-evo.service"
printf '%s' "$MAIN_UNIT" > "$UNIT_DIR/codelens-main.service"
printf '%s' "$WATCHDOG_SERVICE" > "$UNIT_DIR/codelens-watchdog.service"
printf '%s' "$WATCHDOG_TIMER" > "$UNIT_DIR/codelens-watchdog.timer"
chmod 644 "$UNIT_DIR"/codelens-*.service "$UNIT_DIR"/codelens-watchdog.timer

# 旧的手工进程（run.sh 起的）让位给 systemd，避免端口冲突
if [ -f "$REPO/codelens.pid" ] || [ -f "$REPO/evo.pid" ]; then
  sh "$REPO/run.sh" stop >/dev/null 2>&1 || true
fi

$SYSTEMCTL daemon-reload
$SYSTEMCTL enable --now codelens-evo.service codelens-main.service codelens-watchdog.timer
if [ "$MODE" = "user" ]; then
  loginctl enable-linger "$RUN_USER" 2>/dev/null || echo "提示：未能开启 linger（loginctl enable-linger $RUN_USER），退出登录后服务可能停。"
fi

sleep 3
$SYSTEMCTL --no-pager --lines=0 status codelens-evo.service codelens-main.service codelens-watchdog.timer 2>/dev/null | head -20 || true
echo
echo "完成。开机自动运行已启用（$WANTED）。"
echo "  入口：http://127.0.0.1:8789/   （/evo/ 推演工作台，/rsi RSI 看板）"
echo "  日志：tail -f $REPO/codelens.log $REPO/evo.log"
echo "  状态：systemctl status codelens-main codelens-evo codelens-watchdog.timer"
echo "  停用：sudo sh deploy/systemd/install-autostart.sh --uninstall"
