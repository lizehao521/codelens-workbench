/**
 * V9 · §13.1 三指标登记台账校验（R12-3 · 档 C 人工登记 + 反假绿）。
 *
 * 抽成纯函数：不读盘、不 process.exit、不写结果数组，只把台账文本 → 违规数组返回给闸脚本。
 * 这样 check-value.mjs 只留参数解析 + 调库 + 输出，判定逻辑可被单文件夹具直接喂文本复用。
 *
 * 口径（对应 R12-C §7 反假绿断言）：
 *   - 必备字段齐；metric ∈ 枚举；窗口 30±3 天（27..33 天）；
 *   - basis=manual 必须有 evidence_cmd 且 sample_rows ≥ 1（样本为零须回落「无观测」）；
 *   - 同 metric 同窗口不得重复登记；
 *   - basis=telemetry 一律 not-implemented 拒收：仓库无 origin/工时列，遥测复算通道未落地，
 *     人工填数不得冒充遥测，也不做"值相同即过"的恒等式校验。
 */

export const METRIC_ENUM = ['active_use', 'maintenance_cost', 'external_users'];
export const METRIC_FIELDS = [
  'id',
  'metric',
  'window_start',
  'window_end',
  'value',
  'unit',
  'basis',
  'evidence_cmd',
  'sample_rows',
  'registrant',
  'at',
];

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86400000;
const WINDOW_MIN_DAYS = 27;
const WINDOW_MAX_DAYS = 33;

/**
 * 校验台账文本。
 * @param {string} text metrics-log.jsonl 全文（一行一 JSON）
 * @returns {{ total: number, errors: string[] }} total=非空行数；errors=违规描述（空数组即通过）
 */
export function evaluateMetricsLog(text) {
  const lines = String(text ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const errors = [];
  const seen = new Map();

  lines.forEach((line, i) => {
    let row;
    try {
      row = JSON.parse(line);
    } catch (e) {
      errors.push(`行 ${i + 1}: 不是合法 JSON — ${e.message}`);
      return;
    }
    const id = row.id ?? `行${i + 1}`;

    const missing = METRIC_FIELDS.filter((k) => row[k] === undefined || row[k] === null || row[k] === '');
    if (missing.length) errors.push(`${id}: 缺字段 ${missing.join('/')}`);

    if (row.metric && !METRIC_ENUM.includes(row.metric))
      errors.push(`${id}: metric=${row.metric} 不在枚举 ${METRIC_ENUM.join('/')}`);

    const ws = String(row.window_start ?? '');
    const we = String(row.window_end ?? '');
    if (!ISO.test(ws) || !ISO.test(we)) {
      errors.push(`${id}: window_start/window_end 必须是 YYYY-MM-DD`);
    } else {
      const days = (Date.parse(we) - Date.parse(ws)) / DAY_MS;
      if (days < WINDOW_MIN_DAYS || days > WINDOW_MAX_DAYS)
        errors.push(`${id}: 窗口 ${ws}~${we} 跨度 ${days.toFixed(1)} 天，不在 30±3 天`);
    }

    if (row.basis === 'manual') {
      if (!String(row.evidence_cmd ?? '').trim())
        errors.push(`${id}: basis=manual 必须有 evidence_cmd（可复算/可查库命令）`);
      if (!(Number(row.sample_rows) >= 1))
        errors.push(`${id}: basis=manual 必须 sample_rows ≥ 1（样本为零须回落「无观测」）`);
    } else if (row.basis === 'telemetry') {
      errors.push(
        `${id}: telemetry-basis not-implemented（仓库无 origin/工时列，遥测复算通道未落地；人工填数不得冒充遥测，亦不做"值相同即过"的恒等式校验）`,
      );
    } else {
      errors.push(`${id}: basis=${row.basis} 不在 manual/telemetry`);
    }

    const key = `${row.metric ?? ''}|${ws}|${we}`;
    if (seen.has(key)) errors.push(`${id}: 与 ${seen.get(key)} 同 metric 同窗口重复登记`);
    else seen.set(key, row.id);
  });

  return { total: lines.length, errors };
}
