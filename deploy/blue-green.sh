#!/usr/bin/env bash
# blue-green.sh — CodeLens 单机蓝绿部署 / 回滚 / 灰度（docker compose + nginx 上游切换）
#
# 设计要点：
#   1. 一次构建、多环境晋升：镜像只按 sha-<commit> / vX.Y.Z 晋升，禁止 latest；
#   2. 先起备槽 → 回环健康检查（必须 status=ok）→ 切换 nginx 上游 → 经 nginx 复验 → 才写状态；
#      任何一步失败都回写原上游并停掉备槽（fail-closed，活跃槽不受影响）；
#   3. 旧槽停容器但保留镜像 + 状态记录，rollback 可秒级把流量切回上一版本；
#   4. 全程无手工步骤，可在 CI 里通过 ssh 调用：bash deploy/blue-green.sh deploy --image <ref>
#
# 用法：
#   ./blue-green.sh deploy --image ghcr.io/owner/repo:sha-<commit> [--expect-commit <sha>]
#   ./blue-green.sh canary --slot green --percent 20      # 分步放量（5 → 25 → 50 → 100）
#   ./blue-green.sh switch --slot green                   # 直接切到已有槽位
#   ./blue-green.sh rollback                              # 切回上一活跃槽
#   ./blue-green.sh status
#
# 可覆盖的环境变量（也可写进 $BASE_DIR/.deploy/blue-green.env）：
#   BASE_DIR COMPOSE_FILE ENV_FILE STATE_DIR UPSTREAM_FILE NGINX_RELOAD_CMD
#   BLUE_PORT GREEN_PORT HEALTH_TIMEOUT_S PUBLIC_HEALTH_URL

set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BASE_DIR="${BASE_DIR:-$(cd "$SCRIPT_DIR/.." && pwd)}"

# 主机级覆盖（可选）
if [[ -f "$BASE_DIR/.deploy/blue-green.env" ]]; then
  # shellcheck disable=SC1091
  source "$BASE_DIR/.deploy/blue-green.env"
fi

COMPOSE_FILE="${COMPOSE_FILE:-$BASE_DIR/deploy/docker-compose.bluegreen.yml}"
ENV_FILE="${ENV_FILE:-$BASE_DIR/deploy/codelens.env}"
STATE_DIR="${STATE_DIR:-$BASE_DIR/.deploy}"
UPSTREAM_FILE="${UPSTREAM_FILE:-/etc/nginx/conf.d/codelens-upstream.conf}"
NGINX_RELOAD_CMD="${NGINX_RELOAD_CMD:-nginx -t -q && nginx -s reload}"
BLUE_PORT="${BLUE_PORT:-8789}"
GREEN_PORT="${GREEN_PORT:-8790}"
HEALTH_TIMEOUT_S="${HEALTH_TIMEOUT_S:-60}"
PUBLIC_HEALTH_URL="${PUBLIC_HEALTH_URL:-http://127.0.0.1:8788/api/health}"
PUBLIC_HEALTH_ATTEMPTS="${PUBLIC_HEALTH_ATTEMPTS:-10}"

mkdir -p "$STATE_DIR"

log()  { printf '[blue-green %s] %s\n' "$(date -u +%FT%TZ)" "$*"; }
die()  { printf '[blue-green %s] ERROR: %s\n' "$(date -u +%FT%TZ)" "$*" >&2; exit 1; }

slot_port() {
  case "$1" in
    blue)  printf '%s' "$BLUE_PORT" ;;
    green) printf '%s' "$GREEN_PORT" ;;
    *) die "未知槽位: $1（只接受 blue|green）" ;;
  esac
}

other_slot() { [[ "$1" == "blue" ]] && printf 'green' || printf 'blue'; }

active_slot() { [[ -f "$STATE_DIR/active" ]] && cat "$STATE_DIR/active" || true; }

compose() {
  local image="$1"; shift
  CODELENS_IMAGE="$image" CODELENS_ENV_FILE="$ENV_FILE" BLUE_PORT="$BLUE_PORT" GREEN_PORT="$GREEN_PORT" \
    docker compose -f "$COMPOSE_FILE" "$@"
}

# 轮询回环健康检查：只认 status=ok（degraded 视为未就绪，fail-closed）
wait_healthy() {
  local port="$1" deadline body
  deadline=$(( $(date +%s) + HEALTH_TIMEOUT_S ))
  while [[ $(date +%s) -lt $deadline ]]; do
    body="$(curl -fsS --max-time 2 "http://127.0.0.1:${port}/api/health" 2>/dev/null || true)"
    if printf '%s' "$body" | grep -q '"status":"ok"'; then
      printf '%s' "$body"
      return 0
    fi
    sleep 1
  done
  return 1
}

# 经 nginx 的对外复验（多试几次，避免 reload 生效瞬间的 502）
verify_public() {
  local expect_commit="${1:-}" body
  for ((i = 1; i <= PUBLIC_HEALTH_ATTEMPTS; i++)); do
    body="$(curl -fsS --max-time 3 "$PUBLIC_HEALTH_URL" 2>/dev/null || true)"
    if printf '%s' "$body" | grep -q '"status":"ok"'; then
      if [[ -n "$expect_commit" ]] && ! printf '%s' "$body" | grep -q "\"gitCommit\":\"${expect_commit:0:7}"; then
        log "对外版本校验未通过：期望 commit ${expect_commit:0:7}，实际响应：$body"
        return 1
      fi
      return 0
    fi
    sleep 1
  done
  return 1
}

write_upstream() {
  local content="$1" tmp
  tmp="$(mktemp "${UPSTREAM_FILE}.XXXXXX")"
  printf '%s\n' "$content" > "$tmp"
  chmod 0644 "$tmp"
  mv -f "$tmp" "$UPSTREAM_FILE"
  if ! sh -c "$NGINX_RELOAD_CMD"; then
    log "nginx reload 失败（配置未生效）"
    return 1
  fi
}

write_single_upstream() {
  local slot="$1"
  write_upstream "# managed by deploy/blue-green.sh — 手工修改会被下次发布覆盖
upstream codelens_backend {
    keepalive 16;
    server 127.0.0.1:$(slot_port "$slot");
}"
}

write_canary_upstream() {
  local stable="$1" candidate="$2" percent="$3"
  local stable_weight=$(( 100 - percent )) cand_weight="$percent"
  write_upstream "# managed by deploy/blue-green.sh（灰度 ${percent}%）— 手工修改会被下次发布覆盖
upstream codelens_backend {
    least_conn;
    server 127.0.0.1:$(slot_port "$stable") weight=${stable_weight};
    server 127.0.0.1:$(slot_port "$candidate") weight=${cand_weight};
}"
}

save_slot_image() { printf '%s' "$2" > "$STATE_DIR/$1.image"; }
slot_image()      { cat "$STATE_DIR/$1.image" 2>/dev/null || true; }

cmd_deploy() {
  local image="" expect="" active standby
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --image) image="${2:-}"; shift 2 ;;
      --expect-commit) expect="${2:-}"; shift 2 ;;
      *) die "deploy 未知参数: $1" ;;
    esac
  done
  [[ -n "$image" ]] || die "必须提供 --image"
  [[ "$image" == *":latest" ]] && die "禁止部署 latest 标签（必须 sha-<commit> 或 vX.Y.Z）"

  active="$(active_slot)"
  [[ -n "$active" ]] || active="green"     # 首次部署：把 blue 当备槽
  standby="$(other_slot "$active")"
  log "当前活跃槽=${active}($(slot_port "$active"))；备槽=${standby}($(slot_port "$standby"))；目标镜像=${image}"

  # 1) 拉镜像并启动备槽
  compose "$image" pull "codelens-${standby}" || die "拉取镜像失败: $image"
  compose "$image" up -d --no-deps --force-recreate "codelens-${standby}"

  # 2) 备槽就绪前，流量仍在活跃槽；不健康就停掉备槽，原状退出
  if ! wait_healthy "$(slot_port "$standby")" > /dev/null; then
    log "备槽 ${standby} 健康检查超时（${HEALTH_TIMEOUT_S}s），停止备槽，保持流量在 ${active}"
    compose "$image" stop "codelens-${standby}" >/dev/null 2>&1 || true
    exit 1
  fi

  # 3) 切 nginx 上游（先备份旧上游，失败可回写）
  local backup
  backup="$(mktemp)"
  [[ -f "$UPSTREAM_FILE" ]] && cp "$UPSTREAM_FILE" "$backup" || true
  if ! write_single_upstream "$standby"; then
    if [[ -s "$backup" ]]; then cp "$backup" "$UPSTREAM_FILE" && sh -c "$NGINX_RELOAD_CMD" || true; fi
    compose "$image" stop "codelens-${standby}" >/dev/null 2>&1 || true
    die "切换上游失败，已回写原配置"
  fi

  # 4) 经 nginx 对外复验（可校验 commit 防呆）
  if ! verify_public "${expect:-}"; then
    log "对外复验失败，回滚上游到 ${active}"
    if [[ -s "$backup" ]]; then cp "$backup" "$UPSTREAM_FILE"; else write_single_upstream "$active" || true; fi
    sh -c "$NGINX_RELOAD_CMD" || true
    compose "$image" stop "codelens-${standby}" >/dev/null 2>&1 || true
    rm -f "$backup"
    exit 1
  fi
  rm -f "$backup"

  # 5) 记录状态：active 迁移；旧槽保留镜像记录供秒级回滚，仅停容器释放资源。
  #    首次部署时旧槽从未记录过镜像（slot_image 为空），不能把它写成 previous —— 否则
  #    rollback 会指向一个没有镜像的槽位；此时清掉 previous，语义是「没有可回滚版本」。
  printf '%s' "$standby" > "$STATE_DIR/active"
  if [[ -n "$(slot_image "$active")" ]]; then
    printf '%s' "$active" > "$STATE_DIR/previous"
  else
    rm -f "$STATE_DIR/previous"
  fi
  save_slot_image "$standby" "$image"
  compose "$image" stop "codelens-${active}" >/dev/null 2>&1 || true
  log "切换成功：active=${standby} image=${image}（旧槽 ${active} 已停容器，可 rollback）"
}

cmd_switch() {
  local slot="" expect=""
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --slot) slot="${2:-}"; shift 2 ;;
      --expect-commit) expect="${2:-}"; shift 2 ;;
      *) die "switch 未知参数: $1" ;;
    esac
  done
  [[ "$slot" == "blue" || "$slot" == "green" ]] || die "switch 需要 --slot blue|green"
  local img; img="$(slot_image "$slot")"
  [[ -n "$img" ]] || die "槽位 $slot 没有已记录的镜像，先做一次 deploy"
  local active; active="$(active_slot)"
  wait_healthy "$(slot_port "$slot")" > /dev/null || die "槽位 $slot 当前不健康，拒绝切换"
  write_single_upstream "$slot"
  verify_public "${expect:-}" || die "对外复验失败"
  printf '%s' "$slot" > "$STATE_DIR/active"
  if [[ -n "$active" && "$active" != "$slot" ]]; then
    printf '%s' "$active" > "$STATE_DIR/previous"
    # 切流成立后停旧槽释放内存（1C2G 主机同时跑两个 Node 驻留进程会吃紧）；
    # rollback 会用 previous 槽记录的镜像重新 up，所以停容器不影响秒级回滚。
    local old_img; old_img="$(slot_image "$active")"
    if [[ -n "$old_img" ]]; then compose "$old_img" stop "codelens-${active}" >/dev/null 2>&1 || true; fi
  fi
  log "已切到 ${slot}（image=${img}）"
}

cmd_canary() {
  local slot="" percent=""
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --slot) slot="${2:-}"; shift 2 ;;
      --percent) percent="${2:-}"; shift 2 ;;
      *) die "canary 未知参数: $1" ;;
    esac
  done
  [[ "$slot" == "blue" || "$slot" == "green" ]] || die "canary 需要 --slot"
  [[ "$percent" =~ ^[0-9]+$ ]] && (( percent >= 0 && percent <= 100 )) || die "percent 必须是 0-100 整数"
  local active; active="$(active_slot)"
  [[ "$active" != "$slot" ]] || die "候选槽 $slot 已是活跃槽"

  wait_healthy "$(slot_port "$slot")" > /dev/null || die "候选槽 $slot 不健康，拒绝放量"
  if (( percent == 100 )); then
    cmd_switch --slot "$slot"
    return 0
  fi
  write_canary_upstream "$active" "$slot" "$percent"
  log "灰度已生效：${slot} 承接 ${percent}% 流量（活跃槽 ${active} 承接 $((100 - percent))%）"
  log "观察 SLO（错误率/延迟）后推进：canary --slot $slot --percent <更大值>，或 rollback"
}

cmd_rollback() {
  local prev; prev="$(cat "$STATE_DIR/previous" 2>/dev/null || true)"
  [[ -n "$prev" ]] || die "没有 previous 记录，无法回滚"
  local img; img="$(slot_image "$prev")"
  [[ -n "$img" ]] || die "槽位 $prev 没有镜像记录"
  local active; active="$(active_slot)"
  log "回滚：${active} -> ${prev}（image=${img}）"
  compose "$img" up -d --no-deps --force-recreate "codelens-${prev}"
  wait_healthy "$(slot_port "$prev")" > /dev/null || die "回滚槽位 ${prev} 不健康"
  write_single_upstream "$prev"
  verify_public || die "回滚后对外复验失败（请人工介入：检查 nginx 与容器日志）"
  printf '%s' "$prev" > "$STATE_DIR/active"
  printf '%s' "$active" > "$STATE_DIR/previous"
  log "回滚完成：active=${prev}"
}

cmd_status() {
  local active; active="$(active_slot)"
  log "active=${active:-<none>} previous=$(cat "$STATE_DIR/previous" 2>/dev/null || echo '<none>')"
  for s in blue green; do
    printf '  %-5s port=%s image=%s health=' "$s" "$(slot_port "$s")" "$(slot_image "$s")"
    curl -fsS --max-time 2 "http://127.0.0.1:$(slot_port "$s")/api/health" 2>/dev/null | head -c 120 || true
    printf '\n'
  done
}

usage() {
  sed -n '2,26p' "$0"
}

main() {
  local cmd="${1:-}"; shift || true
  case "$cmd" in
    deploy)   cmd_deploy "$@" ;;
    canary)   cmd_canary "$@" ;;
    switch)   cmd_switch "$@" ;;
    rollback) cmd_rollback "$@" ;;
    status)   cmd_status "$@" ;;
    *) usage; exit 2 ;;
  esac
}

main "$@"
