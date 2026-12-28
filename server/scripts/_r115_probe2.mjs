/**
 * 轮 115 · 探针2（只读）：把缺口池剩余条目、缺陷账本 candidate 明细、
 * 以及双账本的字段对照打出来，供择优与立项。
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const SERVER = process.cwd();
const ROOT = path.resolve(SERVER, '..');

const j = (p) => {
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; }
};

const gapPool = j(path.join(SERVER, 'self-upgrade', 'backlog.json'));
const ledger = j(path.join(ROOT, '.self-upgrade', 'backlog.json'));

const notDone = (gapPool?.items ?? []).filter((i) => i.status !== 'done' && i.status !== 'dropped-by-user');
console.log('=== 缺口池非 done 条目 ===');
console.log(JSON.stringify(notDone.map((i) => ({ id: i.id, status: i.status, agentActionable: i.agentActionable, size: i.size, targetHint: i.targetHint, title: i.title })), null, 2));

const cands = (ledger?.entries ?? []).filter((e) => e.status === 'candidate');
console.log('=== 缺陷账本 candidate 条目数 ===', cands.length);
console.log(JSON.stringify(cands.slice(0, 3).map((e) => ({
  id: e.id,
  status: e.status,
  defectCount: e.defects?.length,
  sources: [...new Set((e.defects ?? []).map((d) => d.source))],
  agentActionableAny: (e.defects ?? []).some((d) => d.agentActionable),
  dedupKeys: [...new Set((e.defects ?? []).map((d) => d.dedupKey))].slice(0, 2),
})), null, 2));

// candidate 中 agentActionable=true 的条目数（promote 本该转正却仍是 candidate → 未转正积压）
const candsActionable = cands.filter((e) => (e.defects ?? []).some((d) => d.agentActionable)).length;
console.log('=== candidate 且含 agentActionable=true 的条目数 ===', candsActionable);

// 缺口池 open 条
const open = (gapPool?.items ?? []).filter((i) => i.status === 'open');
console.log('=== 缺口池 open 条目 ===');
console.log(JSON.stringify(open, null, 2));

console.log('=== 文件存在性 ===');
console.log(JSON.stringify({
  gapPool: existsSync(path.join(SERVER, 'self-upgrade', 'backlog.json')),
  defectLedger: existsSync(path.join(ROOT, '.self-upgrade', 'backlog.json')),
  proposals: existsSync(path.join(ROOT, '.self-upgrade', 'proposals.jsonl')),
}, null, 2));
