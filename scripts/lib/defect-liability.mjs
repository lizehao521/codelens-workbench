/**
 * 缺陷台账的「负债」读数与分摊判据（R14 · v2.88.3）。
 *
 * 为什么单独立一份：原先「到期未复核」只看 `recheck_date < today`，于是 35 条 deferred 全压在
 * 2027-01-24 / 2027-01-25 两天 —— 今天数学上不可能红，红线被「到期悬崖」架空。本文件把三件事
 * 变成可复算的纯函数，供 `check-defects.mjs` 与夹具共用（口径只此一份）：
 *
 *   ① `open` 语义 = **当天必须处理的显式负债** → `recheck_date` 必须 == today；
 *   ② `deferred` 语义 = **有授权到期日的延期，但计入负债读数** → `recheck_date` 必须 > today，
 *      且 `recheck_date − deferred_since ≤ 30+3`（超一次授权窗口上限 = 二次延期）；
 *   ③ 分摊：同一到期日的负债 ≤ 8 条，且负债到期日至少落在 3 个不同日期、且都在未来 30+3 天内。
 *
 * 不读盘、不 process.exit；数据由调用方传入。日期一律 `YYYY-MM-DD` 字符串比较（同 ISO 可比）。
 */

/** 同一到期日允许的负债条数上限。 */
export const MAX_PER_DATE = 8;
/** 负债到期日最少落在几个不同日期。 */
export const MIN_DISTINCT_DATES = 3;
/** 授权窗口 30 天（30±3 口径与 §13.1 / V9 一致）。 */
export const WINDOW_DAYS = 30;
export const WINDOW_TOLERANCE = 3;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** `YYYY-MM-DD` → 当天 00:00 UTC 的毫秒数；非法返回 NaN。 */
export function dateMs(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return NaN;
  const t = Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  return Number.isFinite(t) ? t : NaN;
}

/** b − a 的整天数（向下取整）；任一非法返回 NaN。 */
export function daysBetween(a, b) {
  const ma = dateMs(a);
  const mb = dateMs(b);
  if (!Number.isFinite(ma) || !Number.isFinite(mb)) return NaN;
  return Math.round((mb - ma) / 86400000);
}

/** `今天是第几天` 口径：由 today 推出窗口右端。 */
export function windowEnd(today) {
  const ms = dateMs(today);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms + (WINDOW_DAYS + WINDOW_TOLERANCE) * 86400000).toISOString().slice(0, 10);
}

const isLiability = (o) => o.status === 'open' || o.status === 'deferred';

/**
 * 负债读数（单一数据源）。
 * @param {Array<object>} rows 台账行（已解析的对象）
 * @param {string} today `YYYY-MM-DD`
 */
export function computeLiability(rows, today) {
  const items = rows.filter(isLiability);
  const byDate = new Map();
  for (const o of items) {
    const d = typeof o.recheck_date === 'string' ? o.recheck_date : '';
    if (!byDate.has(d)) byDate.set(d, []);
    byDate.get(d).push(o.id);
  }
  const dates = [...byDate.keys()].filter((d) => DATE_RE.test(d)).sort();
  const dueWithinWindow = items.filter((o) => {
    const n = daysBetween(today, o.recheck_date);
    return Number.isFinite(n) && n >= 0 && n <= WINDOW_DAYS;
  });
  return {
    open: rows.filter((o) => o.status === 'open').length,
    deferred: rows.filter((o) => o.status === 'deferred').length,
    total: items.length,
    dueWithin30: dueWithinWindow.length,
    byDate: dates.map((d) => ({ date: d, count: byDate.get(d).length, ids: byDate.get(d) })),
    maxPerDate: dates.length ? Math.max(...dates.map((d) => byDate.get(d).length)) : 0,
    distinctDates: dates.length,
    windowEnd: windowEnd(today),
  };
}

/**
 * 分摊判据：同日期 ≤ MAX_PER_DATE；≥ MIN_DISTINCT_DATES 个日期；所有到期日在 (today, windowEnd]。
 * @returns {{ ok: boolean, problems: string[] }}
 */
export function checkRepartition(rows, today) {
  const l = computeLiability(rows, today);
  const problems = [];
  for (const b of l.byDate) {
    if (b.count > MAX_PER_DATE) problems.push(`${b.date} 压了 ${b.count} 条（上限 ${MAX_PER_DATE}）`);
  }
  if (l.distinctDates < MIN_DISTINCT_DATES) {
    problems.push(`到期日只落在 ${l.distinctDates} 个日期（至少 ${MIN_DISTINCT_DATES} 个）：${l.byDate.map((b) => b.date).join(' / ') || '（无）'}`);
  }
  for (const o of rows.filter(isLiability)) {
    const n = daysBetween(today, o.recheck_date);
    if (!Number.isFinite(n)) problems.push(`${o.id} 到期日不可解析（${o.recheck_date}）`);
    else if (n <= 0) problems.push(`${o.id} 到期日 ${o.recheck_date} 不在未来（≤ today）`);
    else if (n > WINDOW_DAYS + WINDOW_TOLERANCE) problems.push(`${o.id} 到期日 ${o.recheck_date} 超出窗口（> ${WINDOW_DAYS}+${WINDOW_TOLERANCE} 天）`);
  }
  return { ok: problems.length === 0, problems, liability: l };
}

/**
 * 逐条语义判据（返回 `{code, msg}`，code 用于闸分类，**不靠正则去猜**）：
 *   expired         —— deferred 到期日已到/已过（到期当天必须改判 open/fixed）
 *   defer-span      —— deferred 跨期 > 30+3 天（二次延期）
 *   deferred-since  —— deferred 缺首挂日（无从判定是否二次延期）
 *   open-not-today  —— open 到期日 ≠ today（把"今天必须做"偷改成延期）
 */
export function checkRowSemantics(row, today) {
  const o = row;
  const out = [];
  if (o.status === 'deferred') {
    const n = daysBetween(today, o.recheck_date);
    if (Number.isFinite(n) && n <= 0) {
      out.push({ code: 'expired', msg: `${o.id} 到期日 ${o.recheck_date} 已到/已过：到期当天必须改判 open 或 fixed，不允许再延期` });
    }
    if (typeof o.deferred_since !== 'string' || !DATE_RE.test(o.deferred_since)) {
      out.push({ code: 'deferred-since', msg: `${o.id} 缺 deferred_since（首挂日必须留痕，否则无法判定是否二次延期）` });
    } else {
      const span = daysBetween(o.deferred_since, o.recheck_date);
      if (!Number.isFinite(span)) out.push({ code: 'deferred-since', msg: `${o.id} deferred_since=${o.deferred_since} 与到期日不可比` });
      else if (span > WINDOW_DAYS + WINDOW_TOLERANCE) {
        out.push({ code: 'defer-span', msg: `${o.id} 首挂 ${o.deferred_since} → 到期 ${o.recheck_date} 跨 ${span} 天，超过一次授权窗口（${WINDOW_DAYS}+${WINDOW_TOLERANCE} 天）= 二次延期` });
      }
    }
  }
  if (o.status === 'open') {
    const n = daysBetween(today, o.recheck_date);
    if (!Number.isFinite(n)) out.push({ code: 'open-not-today', msg: `${o.id} open 行缺合法 recheck_date（当天必须处理 → 到期日必须是今天 ${today}）` });
    else if (n !== 0) out.push({ code: 'open-not-today', msg: `${o.id} open 行的到期日 ${o.recheck_date} ≠ today（open = 当天必须处理的显式负债；要延期请改判 deferred 并给授权到期日）` });
  }
  return out;
}
