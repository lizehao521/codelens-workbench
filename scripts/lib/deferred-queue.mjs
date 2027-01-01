/**
 * 到期日队列的纯函数层（C 阶段 · N-C4 延伸）。
 *
 * 口径单一来源：`scripts/lib/defect-liability.mjs`（computeLiability），本文件只做「把队列
 * 读数渲染成可复算文本」与「比对现有文本是否与复算一致」，不新增判定、不改 D5/D10 强度。
 * 无副作用：不读盘、不 process.exit；数据全由调用方传入。
 */
import { computeLiability } from './defect-liability.mjs';

/** 队列文件（只读派生，勿手改）在仓内的相对路径。 */
export const QUEUE_PATH = 'docs/review/deferred-queue.md';

/**
 * 把台账行渲染为队列文本。同一份输入必须逐字节一致（可复算）：
 * - 到期日升序；同日缺陷 id 字典序；表外无任何时间戳/今天日期（内容不随复算日漂移）。
 * @param {Array<object>} rows 台账行（已解析对象）
 * @param {string} today `YYYY-MM-DD`（只影响摘录里「今天复算」的窗口口径，不入正文）
 */
export function renderQueue(rows, today = '') {
  // 队列口径只收 deferred（open 属当日显式负债、不进入延期队列）；判定仍由 computeLiability 单一来源给出
  const l = computeLiability(rows.filter((o) => o.status === 'deferred'), today);
  const byDate = l.byDate
    .filter((b) => b.ids.length)
    .map((b) => ({ date: b.date, count: b.ids.length, ids: [...b.ids].sort() }));
  const total = byDate.reduce((n, b) => n + b.count, 0);
  const first = byDate.length ? byDate[0].date : '—';
  const last = byDate.length ? byDate[byDate.length - 1].date : '—';
  const lines = [
    '# 到期日队列（只读派生，勿手改）',
    '',
    '> 派生源：`docs/review/defects.jsonl`（仅 `status=deferred` 行）。口径单一来源：`scripts/lib/defect-liability.mjs` 的 `computeLiability`。',
    '> 复算：`node scripts/deferred-queue.mjs --write`；核验：`node scripts/deferred-queue.mjs --check`（不一致即 FAIL）。',
    '> 本文件是只读派生：不含任何复核结论、不预填复核记录；`defects.jsonl` 历史行序未改动。',
    '> C 阶段（N-C4 延伸）· attribution=human。',
    '',
    `共 ${total} 条 / ${byDate.length} 个到期日；最早 ${first}；最晚 ${last}。`,
    '',
    '| 到期日 | 条数 | 缺陷 id（稳定排序） |',
    '|---|---|---|',
    ...byDate.map((b) => `| ${b.date} | ${b.count} | ${b.ids.join(', ')} |`),
    '',
  ];
  return { text: lines.join('\n'), total, dates: byDate.length, first, last, byDate };
}

/**
 * 比对现有文本与复算文本（去 CRLF、去尾随空行后逐字节比较）。
 * @returns {{ ok: boolean, reason: string }}
 */
export function checkQueue(existing, expected) {
  const norm = (s) => String(s ?? '').replace(/\r\n/g, '\n').replace(/\n+$/, '');
  if (existing === null || existing === undefined) return { ok: false, reason: '队列文件不存在' };
  if (norm(existing) === norm(expected)) return { ok: true, reason: '一致' };
  const a = norm(existing).split('\n');
  const b = norm(expected).split('\n');
  let i = 0;
  while (i < Math.min(a.length, b.length) && a[i] === b[i]) i += 1;
  return {
    ok: false,
    reason: `与复算不一致（首个分歧在第 ${i + 1} 行：现「${(a[i] ?? '（缺行）').slice(0, 60)}」vs 复算「${(b[i] ?? '（缺行）').slice(0, 60)}」）`,
  };
}
