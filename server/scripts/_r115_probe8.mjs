/**
 * 轮 115 · 探针8：核对「同一 dedupKey 同时存在于 candidate 条目与 agent_actionable 条目」
 * —— 这是探针4 测到 dupDedupKeys=17 的根因。
 *
 * 假设：candidate 条目与 agent_actionable 条目**共享同一 dedupKey**，
 * 说明 promote 转正时「把同一个键的候选留在 candidate 里」——
 * 也就是说，candidate 与 agent_actionable 是**同一件事的两份账**。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), '..');
const ledger = JSON.parse(readFileSync(path.join(ROOT, '.self-upgrade', 'backlog.json'), 'utf8'));

const byKey = new Map();
for (const e of ledger.entries ?? []) {
  for (const d of e.defects ?? []) {
    if (!byKey.has(d.dedupKey)) byKey.set(d.dedupKey, { statuses: new Set(), entries: new Set() });
    const rec = byKey.get(d.dedupKey);
    rec.statuses.add(e.status);
    rec.entries.add(e.id);
  }
}

const shared = [...byKey.entries()].filter(([, v]) => v.statuses.size > 1);
console.log('=== 同一 dedupKey 跨状态（candidate 与 agent_actionable 同时出现）===', shared.length);
console.log(JSON.stringify(shared.slice(0, 5).map(([k, v]) => ({
  dedupKey: k,
  statuses: [...v.statuses],
  entries: [...v.entries],
})), null, 2));

console.log('=== 每个 dedupKey 的条目数分布 ===');
const dist = {};
for (const [, v] of byKey) dist[v.entries.size] = (dist[v.entries.size] || 0) + 1;
console.log(JSON.stringify(dist, null, 2));

console.log('=== 总 dedupKey 数 / 总缺陷数 / 总条目数 ===');
console.log(byKey.size, 'keys');
console.log((ledger.entries ?? []).reduce((n, e) => n + (e.defects?.length ?? 0), 0), 'defects');
console.log((ledger.entries ?? []).length, 'entries');
