/**
 * 轮 115 · 探针13：确认「并入（dedup 命中）不触发转正」的实锤路径。
 *
 * 现场：探针12 ② 把 actionable 缺陷并入 candidate 条目后，条目里已有 actionable=true，
 * 但 status 仍是 candidate —— 直到下一次 promote 才转正。
 *
 * 关键：`agent-finish.ts` 的收尾段是
 *   `if (defects.length === 0) return;`  ← 没有任何缺陷就不调 promote
 *   `writeToBacklog(defects)` → `promoteAgentActionable()`
 * 也就是说：**并入既有条目**这条路径里，promote 确实会被调（登记段整体跑）。
 * 但**单独调 writeToBacklog** 的场景（如脚本/修复工具/其他调用方）不调 promote → 状态不一致。
 *
 * 于是缺口 = 「状态是 writeToBacklog 的**副产品**，不是它的**不变式**」。
 */
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'r115-probe13-'));
const backlog = path.join(dir, 'backlog.json');
writeFileSync(backlog, JSON.stringify({ entries: [] }, null, 2));

const { writeToBacklog } = await import('../src/services/rsi/defect-registrar.js');

const d = {
  id: 'd-1', source: 'rejected_tool', severity: 'low', symptom: 's', location: 'loc',
  evidence: 'ev', agentActionable: false, at: 1, dedupKey: 'k-same',
};
writeToBacklog([d], backlog);
writeToBacklog([{ ...d, id: 'd-2', agentActionable: true, source: 'error', severity: 'high', at: 2 }], backlog);

const e = JSON.parse(readFileSync(backlog, 'utf8')).entries;
console.log('并入后条目:', JSON.stringify(e.map((x) => ({
  status: x.status,
  n: x.defects.length,
  actionable: x.defects.map((y) => y.agentActionable),
})), null, 2));
console.log('→ 状态与事实不一致？', e[0].status === 'candidate' && e[0].defects.some((y) => y.agentActionable));

rmSync(dir, { recursive: true, force: true });
