/**
 * 轮 115 · 探针12：定位「② 并入」为何没生效。
 *
 * writeToBacklog 的并入条件是：
 *   if (!existing.defects.some((d) => d.id === defect.id)) { existing.defects.push(defect) }
 * id 是 genId() 生成的随机串 → 新缺陷 id 必不与既有相同 → 应该 push。
 * 那为什么探针11 的 ② 没并进去？—— 看 ② 的 defects 数组有两个元素，
 * 其中 `error:run:not_found: x` 是**新 key**，会建**新条目**；
 * `rejected_tool:fs.write:not_found` 与 ① 同 key → 并入既有条目。
 * 但探针11 打印的 `before` 是「所有条目的状态」= ['candidate'] 只有 1 条 —— 说明
 * ② 的 writeToBacklog **根本没被调用**（探针11 漏了这一步）。
 */
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'r115-probe12-'));
const backlog = path.join(dir, 'backlog.json');
writeFileSync(backlog, JSON.stringify({ entries: [] }, null, 2));

const { scanRunForDefects, writeToBacklog, promoteAgentActionable } = await import(
  '../src/services/rsi/defect-registrar.js'
);

const base = { runId: 'r1', sessionId: 's1', provider: 'c', model: 'm', channel: 'react', startedAt: 1, endedAt: null, status: 'running', finishReason: null, stages: [], approvals: [], fileChanges: [], degradedSlots: [], cost: {}, budget: null, budgetAdjustments: [], cutoff: null };

// ① rejected_tool → candidate
const { defects: d1 } = scanRunForDefects({ ...base, tools: [{ callId: 'c1', name: 'fs.write', iteration: 0, status: 'rejected', startedAt: 1, durationMs: 1, risk: 'high', approvalMode: 'hard', effectReversible: false, resultSummary: null, errorCode: 'not_found' }], errors: [] });
writeToBacklog(d1, backlog);
console.log('① 条目状态:', JSON.parse(readFileSync(backlog, 'utf8')).entries.map((e) => ({ s: e.status, n: e.defects.length, act: e.defects.map((d) => d.agentActionable) })));

// ② 同一 dedupKey 的 actionable 缺陷 —— 手动构造（scanRunForDefects 的 error 分支
//    dedupKey = 'error:run:<code>: <msg>'，与 rejected_tool 的 key 不同 → 不会命中）。
const dupKey = d1[0].dedupKey;
const actionable = { ...d1[0], id: 'x-new', agentActionable: true, source: 'error', severity: 'high', at: 99, dedupKey: dupKey };
console.log('② 构造同 key 的 actionable 缺陷，dedupKey =', dupKey);
writeToBacklog([actionable], backlog);
const after = JSON.parse(readFileSync(backlog, 'utf8')).entries;
console.log('② 条目状态:', after.map((e) => ({ s: e.status, n: e.defects.length, act: e.defects.map((d) => d.agentActionable) })));

// ③ promote
const p = promoteAgentActionable(backlog);
console.log('③ promote →', p, JSON.parse(readFileSync(backlog, 'utf8')).entries.map((e) => e.status));

rmSync(dir, { recursive: true, force: true });
