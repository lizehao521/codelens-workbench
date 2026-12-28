/** 轮 113 诊断探针 2：.self-upgrade/backlog.json 结构统计（只读，不入库产物）。 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const ROOT = resolve(import.meta.dirname, '..', '..');
const P = resolve(ROOT, '.self-upgrade', 'backlog.json');
const json = JSON.parse(readFileSync(P, 'utf8'));
const entries = json.entries || [];
console.log('entries', entries.length);
const byStatus = {};
const bySource = {};
let totalDefects = 0;
let actionableEntries = 0;
const entryKeys = new Set();
for (const e of entries) {
  byStatus[e.status] = (byStatus[e.status] || 0) + 1;
  const ds = Array.isArray(e.defects) ? e.defects : [];
  totalDefects += ds.length;
  if (ds.some((d) => d && d.agentActionable === true)) actionableEntries += 1;
  for (const k of Object.keys(e)) entryKeys.add(k);
  for (const d of ds) bySource[`${d.source}|${d.severity}|${d.agentActionable}`] = (bySource[`${d.source}|${d.severity}|${d.agentActionable}`] || 0) + 1;
}
console.log('entry keys', [...entryKeys].sort().join(','));
console.log('byStatus', JSON.stringify(byStatus));
console.log('totalDefects', totalDefects, 'actionableEntries', actionableEntries);
console.log('bySource');
for (const [k, v] of Object.entries(bySource).sort((a, b) => b[1] - a[1])) console.log(' ', k, v);
// 候选（status=candidate 且含 agentActionable）前 5 条摘要
const cand = entries.filter((e) => e.status === 'candidate' && (e.defects || []).some((d) => d.agentActionable === true));
console.log('candidate+actionable', cand.length);
for (const e of cand.slice(0, 5)) {
  console.log('---', e.id, e.status, 'defects', (e.defects || []).length);
  for (const d of (e.defects || []).slice(0, 3)) console.log('   ', d.id, d.source, d.severity, d.agentActionable, d.location, '|', String(d.symptom || '').slice(0, 80));
}
