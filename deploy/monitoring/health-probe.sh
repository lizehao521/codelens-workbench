#!/usr/bin/env bash
# health-probe.sh — 主机侧健康探针 → node_exporter textfile 指标
#
# 为什么需要它：应用没有原生 /metrics，但 /api/health 已经暴露了最关键的黄金信号
# （status / db.ok / sandbox.writable / fatals 计数 / gitCommit）。本脚本每 30s 由
# systemd timer 触发，抓一次 /api/health，落成 Prometheus textfile 指标，供
# prometheus-rules.yml 里的告警规则消费。
#
# 部署：把本脚本随仓库放在 /opt/codelens/deploy/monitoring/，配合同目录的
# codelens-health-probe.{service,timer} 安装到 /etc/systemd/system/。
#
# 用法：
#   deploy/monitoring/health-probe.sh            # 写 textfile（默认 /var/lib/node_exporter/textfile_collector）
#   deploy/monitoring/health-probe.sh --dry-run  # 只打印指标到 stdout，便于排障
#
# 可覆盖环境变量：BASE_DIR HEALTH_URL TEXTFILE_DIR STATE_DIR
set -Eeuo pipefail

BASE_DIR="${BASE_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:8788/api/health}"
TEXTFILE_DIR="${TEXTFILE_DIR:-/var/lib/node_exporter/textfile_collector}"
OUT_FILE="${OUT_FILE:-$TEXTFILE_DIR/codelens_health.prom}"
STATE_DIR="${STATE_DIR:-$BASE_DIR/.deploy}"

DRY_RUN=0
[[ "${1:-}" == "--dry-run" ]] && DRY_RUN=1

body_file="$(mktemp)"
trap 'rm -f "$body_file" "${tmp_out:-}"' EXIT

t0="$(date +%s%N)"
code="$(curl -sS --max-time 5 -o "$body_file" -w '%{http_code}' "$HEALTH_URL" 2>/dev/null || echo 000)"
t1="$(date +%s%N)"
dur="$(awk -v a="$t0" -v b="$t1" 'BEGIN{printf "%.3f",(b-a)/1e9}')"

active="$(cat "$STATE_DIR/active" 2>/dev/null || true)"
active_image=""
if [[ -n "$active" ]]; then
  active_image="$(cat "$STATE_DIR/${active}.image" 2>/dev/null || true)"
fi

# 用 python3 解析 JSON 并转义 Prometheus 标签值（宿主 Ubuntu 默认带 python3）
render() {
  HEALTH_BODY_FILE="$body_file" HEALTH_CODE="$code" DUR="$dur" \
    ACTIVE_SLOT="$active" ACTIVE_IMAGE="$active_image" python3 - <<'PY'
import json, os, re, time

code = os.environ.get("HEALTH_CODE", "000").strip()
dur = float(os.environ.get("DUR", "0") or 0)
try:
    http_ok = bool(code.isdigit()) and 200 <= int(code) < 300
except Exception:
    http_ok = False

data = {}
try:
    with open(os.environ["HEALTH_BODY_FILE"], "r", encoding="utf-8", errors="replace") as f:
        parsed = json.load(f)
        if isinstance(parsed, dict):
            data = parsed
except Exception:
    data = {}

probe_success = 1 if (http_ok and "status" in data) else 0
healthy = 1 if (probe_success and data.get("status") == "ok") else 0
fatals = data.get("fatals") if isinstance(data.get("fatals"), dict) else {}
db = data.get("db") if isinstance(data.get("db"), dict) else {}
sandbox = data.get("sandbox") if isinstance(data.get("sandbox"), dict) else {}

commit = str(data.get("gitCommit") or "")
version = str(data.get("version") or "")
if commit == "unknown":
    commit_label = "unknown"
else:
    commit_label = commit

def as_int(v):
    try:
        return int(v)
    except Exception:
        return 0

def esc(s):
    return str(s).replace("\\", "\\\\").replace('"', '\\"').replace("\n", " ")

# 版本防呆：active 槽记录的镜像若是 sha-<commit> 标签，health.gitCommit 必须与其前缀一致。
# 版本标签（vX.Y.Z）无法从字符串得到 sha → commit_checked=0，不参与 mismatch 告警。
image = os.environ.get("ACTIVE_IMAGE", "")
m = re.search(r":sha-([0-9a-f]{7,40})$", image)
checked, mismatch, expected = 0, 0, ""
if m:
    expected = m.group(1)[:7]
    if commit_label and len(commit_label) >= 7:
        checked = 1
        mismatch = 0 if commit_label.startswith(expected) else 1
    else:
        checked = 1
        mismatch = 1

lines = []
def g(name, help_text, value):
    lines.append(f"# HELP {name} {help_text}")
    lines.append(f"# TYPE {name} gauge")
    lines.append(f"{name} {value}")

g("codelens_health_probe_success", "1 if GET /api/health returned 2xx with parseable JSON", probe_success)
g("codelens_health_ok", "1 if /api/health status == ok", healthy)
g("codelens_health_probe_duration_seconds", "Wall time of the local /api/health probe", f"{dur:.3f}")
g("codelens_health_db_ok", "1 if /api/health db.ok is true", 1 if db.get("ok") is True else 0)
g("codelens_health_sandbox_writable", "1 if /api/health sandbox.writable is true", 1 if sandbox.get("writable") is True else 0)
g("codelens_health_commit_checked", "1 if active slot image has an immutable sha tag to compare against", checked)
g("codelens_health_commit_mismatch", "1 if running gitCommit differs from active slot sha tag prefix", mismatch)
g("codelens_health_last_probe_timestamp_seconds", "Unix time of the last probe", int(time.time()))

lines.append("# HELP codelens_health_fatals_total Process-level fatal counters reported by /api/health")
lines.append("# TYPE codelens_health_fatals_total gauge")
for kind in ("uncaughtException", "unhandledRejection"):
    lines.append(f'codelens_health_fatals_total{{kind="{esc(kind)}"}} {as_int(fatals.get(kind))}')
lines.append(f'codelens_health_fatals_total{{kind="total"}} {as_int(fatals.get("total"))}')

lines.append("# HELP codelens_health_info Build/identity labels of the running server")
lines.append("# TYPE codelens_health_info gauge")
lines.append(
    'codelens_health_info{'
    f'version="{esc(version)}",commit="{esc(commit_label)}",active_slot="{esc(os.environ.get("ACTIVE_SLOT", ""))}",'
    f'expected_commit="{esc(expected)}"'
    "} 1"
)
print("\n".join(lines))
PY
}

if [[ "$DRY_RUN" == "1" ]]; then
  render
  exit 0
fi

mkdir -p "$TEXTFILE_DIR"
tmp_out="$(mktemp "${TEXTFILE_DIR}/.codelens_health.prom.XXXXXX")"
render > "$tmp_out"
chmod 0644 "$tmp_out"
# 原子替换：node_exporter 不会读到半截文件
mv -f "$tmp_out" "$OUT_FILE"
