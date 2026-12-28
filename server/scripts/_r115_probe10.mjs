/**
 * 轮 115 · 探针10（只读）：把「同一批缺陷能不能被转正两次 / 转正状态是否被保留」
 * 以及「17 条 candidate 的病灶」用**单步实测**确认。
 *
 * 关键疑问（决定本轮的立项）：
 *   Q1  promoteAgentActionable 是否真的处理「条目已转正、后又并入新 actionable 缺陷」？
 *   Q2  writeToBacklog 的 dedup 是「按条目查」还是「按 dedupKey 查」？若按**条目**查，
 *       同 dedupKey 的缺陷在**另一个条目**里时会被新建成 candidate 条目 → 重复账本。
 *   Q3  生产账本 17 条 candidate 里有没有「本可转正」的？
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), '..');
const ledger = JSON.parse(readFileSync(path.join(ROOT, '.self-upgrade', 'backlog.json'), 'utf8'));

const cands = (ledger.entries ?? []).filter((e) => e.status === 'candidate');
console.log('Q3 · candidate 条目数:', cands.length);
console.log('Q3 · 其中含 actionable=true 缺陷的条目数:', cands.filter((e) => (e.defects ?? []).some((d) => d.agentActionable)).length);
console.log('Q3 · candidate 条目的 defects 是否都 agentActionable=false:',
  cands.every((e) => (e.defects ?? []).every((d) => !d.agentActionable)));

// Q2：dedup 是「按条目查 e.defects.some(d => d.dedupKey === k)」——即只在单个条目内查。
// 这意味着「同 dedupKey 的缺陷在另一个条目里」时，会新建 candidate 条目。
// 但 dedupKey 生成 = source:location:evidence → 同一场景的 key 相同，跨条目重复是可能的。
// 实测：dedupKey 跨条目重复数
const keyToEntries = new Map();
for (const e of ledger.entries ?? []) {
  for (const d of e.defects ?? []) {
    if (!keyToEntries.has(d.dedupKey)) keyToEntries.set(d.dedupKey, new Set());
    keyToEntries.get(d.dedupKey).add(e.id);
  }
}
const dupAcross = [...keyToEntries.entries()].filter(([, s]) => s.size > 1);
console.log('Q2 · 同 dedupKey 跨条目出现:', dupAcross.length, '示例:', JSON.stringify(dupAcross.slice(0, 2).map(([k, s]) => ({ k, n: s.size }))));

// Q1：直接看代码里的 promote 分支（静态断言）
const src = readFileSync(path.join(process.cwd(), 'src', 'services', 'rsi', 'defect-registrar.ts'), 'utf8');
console.log('Q1 · promote 是否跳过非 candidate 条目:', src.includes("if (entry.status !== 'candidate') continue;"));
console.log('Q1 · promote 是否有「已转正后再评估」路径:', /agent_actionable.*candidate|重新评估/.test(src));
