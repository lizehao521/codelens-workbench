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
 *   - basis=telemetry 白名单制：仅 TELEMETRY_ALLOW 内指标可走遥测，且必须 evidence_cmd 非空
 *     且 sample_rows ≥ 1（可复算）；非白名单指标仍一律拒收。遥测不做"值相同即过"的恒等式校验。
 */

export const METRIC_ENUM = ['active_use', 'maintenance_cost', 'external_users'];
/** 允许走 basis=telemetry 的指标白名单；白名单外指标不得用遥测背书。 */
export const TELEMETRY_ALLOW = ['active_use'];
/**
 * evidence_cmd 的**只读前缀白名单**（R13 · D2-H6 的最小收紧）：闸不执行命令（执行任意命令会把闸变成
 * 代码执行面，另立项），但至少不许把写操作/网络命令登记成"复算"证据。命中其一才认。
 */
export const EVIDENCE_CMD_ALLOW = ['node -e ', 'sqlite3 -readonly ', 'git log ', 'git rev-list ', 'git show '];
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

/** 指标名 → value-check.json project.metrics 的键（双载体口径对账用；R100-C3）。 */
export const METRIC_PROJECT_KEY = { active_use: '主动自用频次' };

/**
 * R100-C3 · 双载体口径一致：manual 登记的 value 必须等于项目段同名指标的 value。
 *
 * 为什么只钉 manual：telemetry 行的读数由 V9 复算（实跑比对）管，项目段读数是人工维护的
 * 「窗口内本人主动自用」，两者本就不同源；manual 行是**人工填的数**，与项目段同源同窗口，
 * 两处给出不同读数（如台账 value=1 而项目段「无观测」）就是口径矛盾 —— 一份数据面两种说法。
 *
 * @param {string} text metrics-log.jsonl 全文
 * @param {Record<string, {value?: unknown}>|undefined} projectMetrics value-check.json 的 project.metrics
 * @returns {string[]} 口径矛盾描述（空数组即一致）
 */
export function checkManualProjectConsistency(text, projectMetrics) {
  const errors = [];
  const lines = String(text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  lines.forEach((line, i) => {
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      return; // JSON 坏行由 evaluateMetricsLog 报，不在此重复判
    }
    if (row.basis !== 'manual') return;
    const key = METRIC_PROJECT_KEY[row.metric];
    if (!key) return;
    const proj = projectMetrics ? projectMetrics[key] : undefined;
    if (!proj || proj.value === undefined) return;
    const a = String(row.value ?? '').trim();
    const b = String(proj.value ?? '').trim();
    if (a !== b)
      errors.push(
        `${row.id ?? `行${i + 1}`}: 口径矛盾 —— 台账 manual value=${a} ≠ 项目段「${key}」value=${b}（同窗口同指标两处读数不一致）`,
      );
  });
  return errors;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86400000;
const WINDOW_MIN_DAYS = 27;
const WINDOW_MAX_DAYS = 33;

/**
 * 校验台账文本。
 * @param {string} text metrics-log.jsonl 全文（一行一 JSON）
 * @returns {{ total: number, errors: string[], telemetry: Array<{id:string,metric:string,evidence_cmd:string,sample_rows:number}> }} total=非空行数；errors=违规描述（空数组即通过）；telemetry=放行的遥测指标及其复算命令
 */
export function evaluateMetricsLog(text) {
  const lines = String(text ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const errors = [];
  const seen = new Map();
  /** 放行的 telemetry 指标（白名单 + 可复算），供闸脚本打印复算宿主。 */
  const telemetry = [];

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
      const cmd = String(row.evidence_cmd ?? '').trim();
      if (!cmd) errors.push(`${id}: basis=manual 必须有 evidence_cmd（可复算/可查库命令）`);
      else if (!EVIDENCE_CMD_ALLOW.some((p) => cmd.startsWith(p)))
        errors.push(`${id}: evidence_cmd 必须是只读命令（允许前缀 ${EVIDENCE_CMD_ALLOW.join(' / ')}）`);
      if (!(Number(row.sample_rows) >= 1))
        errors.push(`${id}: basis=manual 必须 sample_rows ≥ 1（样本为零须回落「无观测」）`);
    } else if (row.basis === 'telemetry') {
      if (!TELEMETRY_ALLOW.includes(row.metric)) {
        errors.push(
          `${id}: 非白名单指标不得走遥测：${row.metric}（白名单 ${TELEMETRY_ALLOW.join('/')}；该指标遥测复算通道未落地，人工填数不得冒充遥测）`,
        );
      } else {
        const cmd = String(row.evidence_cmd ?? '').trim();
        const missingCmd = !cmd;
        if (!missingCmd && !EVIDENCE_CMD_ALLOW.some((p) => cmd.startsWith(p)))
          errors.push(`${id}: evidence_cmd 必须是只读命令（允许前缀 ${EVIDENCE_CMD_ALLOW.join(' / ')}）`);
        const badSample = !(Number(row.sample_rows) >= 1);
        if (missingCmd || badSample) {
          errors.push(
            `${id}: 白名单遥测指标仍须可复算：evidence_cmd 非空${badSample ? ' 且 sample_rows ≥ 1' : ''}（样本为零须回落「无观测」）`,
          );
        } else {
          telemetry.push({
            id: row.id,
            metric: row.metric,
            value: row.value,
            evidence_cmd: String(row.evidence_cmd).trim(),
            sample_rows: Number(row.sample_rows),
          });
        }
      }
    } else {
      errors.push(`${id}: basis=${row.basis} 不在 manual/telemetry`);
    }

    const key = `${row.metric ?? ''}|${ws}|${we}`;
    if (seen.has(key)) errors.push(`${id}: 与 ${seen.get(key)} 同 metric 同窗口重复登记`);
    else seen.set(key, row.id);
  });

  return { total: lines.length, errors, telemetry };
}
