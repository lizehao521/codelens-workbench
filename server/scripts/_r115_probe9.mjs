/**
 * 轮 115 · 探针9：核证「同 dedupKey 同时出现在 candidate 与 agent_actionable」
 * （探针4 的 dupDedupKeys=17 是**按 dedupKey 计数**，探针8 是**按条目计数**，两者口径不同）。
 *
 * 探针8 输出 dupDedupKeys 全为 0（每个 dedupKey 只出现 1 个条目）→ 探针4 的 17 是
 * 「同一 dedupKey 的**缺陷条数**>1」（同一键的多条记录），不是跨条目重复。
 * 这里把两处口径对齐，并直接核「candidate 与 agent_actionable 是否共享 dedupKey」。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), '..');
const ledger = JSON.parse(readFileSync(path.join(ROOT, '.self-upgrade', 'backlog.json'), 'utf8'));

const keyStatus = new Map(); // dedupKey -> Set(status)
for (const e of ledger.entries ?? []) {
  for (const d of e.defects ?? []) {
    if (!keyStatus.has(d.dedupKey)) keyStatus.set(d.dedupKey, new Set());
    keyStatus.get(d.dedupKey).add(e.status);
  }
}
const cross = [...keyStatus.entries()].filter(([, s]) => s.size > 1);
console.log('跨状态 dedupKey 数:', cross.length);

// 每 dedupKey 的缺陷数分布
const countDist = {};
for (const [k] of keyStatus) {
  let n = 0;
  for (const e of ledger.entries ?? []) for (const d of e.defects ?? []) if (d.dedupKey === k) n++;
  countDist[n > 10 ? '>10' : String(n)] = (countDist[n > 10 ? '>10' : String(n)] || 0) + 1;
}
console.log('每 dedupKey 缺陷数分布:', JSON.stringify(countDist));

// candidate 条目的 dedupKey 是否与 agent_actionable 条目的 dedupKey 重合
const candKeys = new Set();
const actKeys = new Set();
for (const e of ledger.entries ?? []) {
  for (const d of e.defects ?? []) {
    if (e.status === 'candidate') candKeys.add(d.dedupKey);
    if (e.status === 'agent_actionable') actKeys.add(d.dedupKey);
  }
}
const overlap = [...candKeys].filter((k) => actKeys.has(k));
console.log('candidate dedupKey 与 agent_actionable 重合:', overlap.length);
console.log('示例:', JSON.stringify(overlap.slice(0, 3)));
console.log('candidate keys 数:', candKeys.size, 'act keys 数:', actKeys.size);
