/**
 * 轮 115 · 探针4（只读）：查 R114-C1 接线之后的剩余缺口。
 *
 * 假说 H1：promoteAgentActionable 只处理 status==='candidate' 的条目。
 *   writeToBacklog 在 dedupKey 命中时会把新缺陷「并入既有条目」——若既有条目
 *   已是 agent_actionable（上一轮已转正），之后又来了一个 agentActionable=true 的
 *   新缺陷，条目状态不会再被 promote 重新评估（它已是 agent_actionable，跳过）。
 *   → 「转正只发生一次」的边界。
 * 假说 H2：candidate 条目里 agentActionable=true 的条目数为 0（探针2 实测）→
 *   promote 是否已经把所有能转的都转完了？若是，则「17 candidate」全是不可转的。
 * 假说 H3：agent_actionable 的消费端是否真的存在（谁读它）？
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), '..');
const ledgerPath = path.join(ROOT, '.self-upgrade', 'backlog.json');

let ledger = { entries: [] };
try { ledger = JSON.parse(readFileSync(ledgerPath, 'utf8')); } catch { /* ignore */ }

const entries = ledger.entries ?? [];
const byStatus = entries.reduce((a, e) => {
  a[e.status] = (a[e.status] || 0) + 1;
  return a;
}, {});

const actionableEntries = entries.filter((e) => e.status === 'agent_actionable');
const candEntries = entries.filter((e) => e.status === 'candidate');

const out = {
  ledgerExists: existsSync(ledgerPath),
  total: entries.length,
  byStatus,
  actionableWithTrueDefect: actionableEntries.filter((e) => (e.defects ?? []).some((d) => d.agentActionable)).length,
  actionableDefectSources: actionableEntries.reduce((a, e) => {
    for (const d of e.defects ?? []) a[d.source] = (a[d.source] || 0) + 1;
    return a;
  }, {}),
  candWithTrueDefect: candEntries.filter((e) => (e.defects ?? []).some((d) => d.agentActionable)).length,
  candDefectSources: candEntries.reduce((a, e) => {
    for (const d of e.defects ?? []) a[d.source] = (a[d.source] || 0) + 1;
    return a;
  }, {}),
  candMaxDefects: candEntries.reduce((m, e) => Math.max(m, (e.defects ?? []).length), 0),
  actionableMaxDefects: actionableEntries.reduce((m, e) => Math.max(m, (e.defects ?? []).length), 0),
  // 是否存在「同一 dedupKey 跨条目重复」→ 说明 promote 之后仍有新 candidate 生成同 key 条目
  dupDedupKeys: (() => {
    const m = new Map();
    for (const e of entries) {
      for (const d of e.defects ?? []) m.set(d.dedupKey, (m.get(d.dedupKey) || 0) + 1);
    }
    return [...m.entries()].filter(([, n]) => n > 1).length;
  })(),
  // 转正后条目里 agentActionable=true 缺陷的占比
  actionableShare: actionableEntries.length
    ? (actionableEntries.filter((e) => (e.defects ?? []).some((d) => d.agentActionable)).length / actionableEntries.length)
    : null,
};

console.log(JSON.stringify(out, null, 2));
