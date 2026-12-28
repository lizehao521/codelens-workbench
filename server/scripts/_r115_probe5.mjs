/**
 * 轮 115 · 探针5（只读）：candidate 里有没有「agentActionable 全 false」的条目，
 * 即 promote 已经把所有能转的都转完了（17 candidate 全是不可转）。
 * 同时看 17 条 candidate 的去重键分布（是否都是 residue 类：rejected_tool/degraded）。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), '..');
const ledger = JSON.parse(readFileSync(path.join(ROOT, '.self-upgrade', 'backlog.json'), 'utf8'));

const cands = (ledger.entries ?? []).filter((e) => e.status === 'candidate');
const rows = cands.map((e) => ({
  id: e.id,
  n: e.defects?.length,
  actionable: (e.defects ?? []).filter((d) => d.agentActionable).length,
  keys: [...new Set((e.defects ?? []).map((d) => d.dedupKey))].slice(0, 3),
  updatedAt: e.updatedAt,
}));
console.log(JSON.stringify(rows, null, 2));
console.log('candidate 总数', cands.length);
console.log('其中 actionable>0 的', rows.filter((r) => r.actionable > 0).length);

// 缺口池条目数
const gap = JSON.parse(readFileSync(path.join(process.cwd(), 'self-upgrade', 'backlog.json'), 'utf8'));
console.log('缺口池 items', gap.items?.length, 'open', (gap.items ?? []).filter((i) => i.status === 'open').length);
console.log('缺口池 updatedAt', gap.updatedAt, 'note', gap.note);
