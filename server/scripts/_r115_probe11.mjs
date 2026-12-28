/**
 * 轮 115 · 探针11：复现「转正后状态不一致」路径。
 *
 * 真实场景（不是构造的）：
 *   ① 条目因**非 actionable 缺陷**建成 candidate（如 rejected_tool / degraded_slot）。
 *   ② 之后同一 dedupKey 命中的**新缺陷**是 actionable=true（source=error）——
 *      writeToBacklog 按 `e.defects.some(d => d.dedupKey === k)` 找既有条目 → **命中** →
 *      并入同一个 candidate 条目 → 该条目里现在既有非 actionable 又有 actionable。
 *   ③ promote 会转正它（因为它是 candidate）。
 *   ④ 但**如果 ③ 没跑**（写盘失败 / 进程崩溃 / 收尾段在 promote 之前退出），
 *      条目就永久停在 candidate —— 下一次 promote 还会转（它是 candidate）。
 *
 *   → 真正的缺口是：**「转正」只在收尾那一刻发生一次，账本里没有不变式闸**。
 *     一旦 promote 没跑成，条目就停在 candidate；**下次收尾也不会补转**
 *     （如果 run 收尾的缺陷登记段没产生新缺陷，`defects.length === 0` 直接 return，
 *      promote 根本不执行）。
 */
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'r115-probe11-'));
const backlog = path.join(dir, 'backlog.json');
writeFileSync(backlog, JSON.stringify({ entries: [] }, null, 2));

const { scanRunForDefects, writeToBacklog, promoteAgentActionable } = await import(
  '../src/services/rsi/defect-registrar.js'
);

// ① 非 actionable 缺陷（rejected_tool）建 candidate 条目
const s1 = { runId: 'r1', sessionId: 's1', provider: 'c', model: 'm', channel: 'react', startedAt: 1, endedAt: null, status: 'running', finishReason: null, stages: [], tools: [{ callId: 'c1', name: 'fs.write', iteration: 0, status: 'rejected', startedAt: 1, durationMs: 1, risk: 'high', approvalMode: 'hard', effectReversible: false, resultSummary: null, errorCode: 'not_found' }], approvals: [], fileChanges: [], errors: [], degradedSlots: [], cost: {}, budget: null, budgetAdjustments: [], cutoff: null };
const { defects: d1 } = scanRunForDefects(s1);
const w1 = writeToBacklog(d1, backlog);
console.log('① rejected_tool 建 candidate 条目:', w1.length, '→', JSON.parse(readFileSync(backlog, 'utf8')).entries.map((e) => e.status));

// ② 同一 dedupKey 的 actionable 缺陷并入同一 candidate 条目
const s2 = { ...s1, errors: [{ code: 'not_found', kind: 'error', message: 'x', at: 2 }] };
const { defects: d2 } = scanRunForDefects(s2);
console.log('② 新缺陷 dedupKey:', d2.map((d) => d.dedupKey));
console.log('② 与 ① 的 dedupKey 相同？', d2.some((d) => d1.some((x) => x.dedupKey === d.dedupKey)));

// ③ 不跑 promote → 状态与事实不一致
const before = JSON.parse(readFileSync(backlog, 'utf8')).entries;
console.log('③ 未 promote 时状态:', before.map((e) => e.status), '含 actionable:', before.map((e) => e.defects.some((d) => d.agentActionable)));

// ④ 补跑 promote
const p = promoteAgentActionable(backlog);
console.log('④ 补 promote →', p, JSON.parse(readFileSync(backlog, 'utf8')).entries.map((e) => e.status));

// ⑤ 再写一个新 actionable 缺陷（不同 key）→ 新 candidate
const s3 = { ...s1, errors: [{ code: 'NEWERR', kind: 'error', message: 'new', at: 3 }] };
const { defects: d3 } = scanRunForDefects(s3);
writeToBacklog(d3, backlog);
console.log('⑤ 新 actionable 缺陷（新 key）→ 条目:', JSON.parse(readFileSync(backlog, 'utf8')).entries.map((e) => e.status));

rmSync(dir, { recursive: true, force: true });
