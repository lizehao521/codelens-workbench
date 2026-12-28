/**
 * 轮 115 · 自用验用（§2 自用定义：经 CodeLens 自身入口真实调用一次并留痕）。
 *
 * 入口：`finishRun`（server/src/services/agent/agent-finish.ts）——
 *   **真实 run 收尾**，不是测试内 import；走的是 R114-C1 接的那条缺陷登记闸。
 *
 * 验 R115-C1：并入 actionable 缺陷后，条目状态必须与事实一致。
 *   构造一个 run：errors 里有 kind='error' 的条目（agentActionable=true）+ rejected tool
 *   （agentActionable=false）。收尾登记 → 落盘 → 读回条目状态。
 *
 * 另加一条**对照**：只跑 `writeToBacklog`（不走收尾）时，状态必须仍保持一致
 *   （因为 R115-C1 修的是 writeToBacklog 自身的不变式）。
 *
 * 运行：node --import tsx scripts/_r115_dogfood.mjs（cwd=server）
 * 痕迹：docs/review/round115-dogfood.txt
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'r115-dogfood-'));
const backlogPath = path.join(dir, 'backlog.json');
writeFileSync(backlogPath, JSON.stringify({ entries: [] }, null, 2) + '\n', 'utf8');
process.env.CODELENS_DEFECT_BACKLOG = backlogPath;

const { finishRun } = await import('../src/services/agent/agent-finish.js');
const { writeToBacklog } = await import('../src/services/rsi/defect-registrar.js');

const lines = [];
const log = (s) => {
  lines.push(s);
  console.log(s);
};

log('# 轮 115 · 自用验用（R115-C1 · writeToBacklog 状态不变式）');
log(`临时账本: ${backlogPath}`);
log('入口: server/src/services/agent/agent-finish.ts → finishRun（真实 run 收尾）');
log('');

function makeRunState() {
  return {
    runId: 'run-115',
    sessionId: 'sess-115',
    provider: 'custom',
    model: 'test',
    channel: 'react',
    startedAt: 1,
    endedAt: null,
    status: 'running',
    finishReason: null,
    stages: [],
    tools: [{
      callId: 'c1', name: 'fs.write', iteration: 0, status: 'rejected', startedAt: 1, durationMs: 10,
      risk: 'high', approvalMode: 'hard', effectReversible: false, resultSummary: null, errorCode: 'not_found',
    }],
    approvals: [],
    fileChanges: [],
    errors: [{ code: 'UPSTREAM', kind: 'error', message: 'boom', at: 2 }],
    degradedSlots: [],
    cost: {
      promptTokens: 0, completionTokens: 0, reviewPromptTokens: 0, reviewCompletionTokens: 0, durationMs: 0,
      refinePromptTokens: 0, refineCompletionTokens: 0, refineCalls: 0, refineDurationMs: 0,
      reasonerPromptTokens: 0, reasonerCompletionTokens: 0, reasonerCalls: 0, reasonerDurationMs: 0,
      reasonerDegraded: false,
    },
    budget: null,
    budgetAdjustments: [],
    cutoff: null,
  };
}

const noopAsync = async () => undefined;
const runState = makeRunState();
const ctx = {
  sse: { runId: 'run-115', emit: () => undefined, emitStage: () => undefined },
  session: { id: 'sess-115', title: '新会话' },
  deps: {
    runState: { get: () => runState, stage: noopAsync, finish: async () => null },
    checkpoint: undefined,
    sessions: { generateTitleFromFirstMessage: () => undefined, maybeUpdateSummary: () => undefined },
    toolCalls: { listBySessionSince: () => [], listBySession: () => [] },
  },
  approvalService: { abortSession: () => undefined },
  reportedRuns: new Set(),
  nonMeasureSessions: new Set(),
  measureSampleCounts: new Map(),
  maybeDepositLesson: () => undefined,
  emitTerminal: false,
};

// ① 真实 run 收尾（缺陷登记段是 fire-and-forget → 轮询等落盘）
finishRun(ctx, 'stop', 1, { promptTokens: 0, completionTokens: 0 });

const readEntries = () => {
  try {
    const j = JSON.parse(readFileSync(backlogPath, 'utf8'));
    return Array.isArray(j.entries) ? j.entries : [];
  } catch {
    return [];
  }
};

let entries = [];
for (let i = 0; i < 200; i++) {
  entries = readEntries();
  if (entries.length > 0) break;
  await new Promise((r) => setTimeout(r, 10));
}

log(`① finishRun 收尾登记 → 条目数 = ${entries.length}`);
log(`   状态分布 = ${JSON.stringify(entries.reduce((a, e) => { a[e.status] = (a[e.status] || 0) + 1; return a; }, {}))}`);
log(`   含 actionable 缺陷的条目数 = ${entries.filter((e) => (e.defects ?? []).some((d) => d.agentActionable)).length}`);

// ② 不变式：不存在「含 actionable 缺陷且 status=candidate」的条目
const inconsistent = entries.filter((e) => e.status === 'candidate' && (e.defects ?? []).some((d) => d.agentActionable));
log(`② 状态与事实不一致条目数 = ${inconsistent.length}`);

// ③ 直接调 writeToBacklog 走「并入」路径（不经收尾）
const d1 = {
  id: 'df-a', source: 'rejected_tool', severity: 'low', symptom: 's', location: 'fs.write',
  evidence: 'not_found', agentActionable: false, at: 10, dedupKey: 'dogfood:merge',
};
writeToBacklog([d1], backlogPath);
const d2 = { ...d1, id: 'df-b', source: 'error', severity: 'high', agentActionable: true, at: 11 };
writeToBacklog([d2], backlogPath);
const merged = readEntries().find((e) => (e.defects ?? []).some((d) => d.dedupKey === 'dogfood:merge'));
log(`③ writeToBacklog 并入后条目状态 = ${merged?.status}（期望 agent_actionable）`);
log(`   缺陷数 = ${merged?.defects?.length}，含 actionable = ${(merged?.defects ?? []).some((d) => d.agentActionable)}`);

// ④ 锁残留
const lockResidue = existsSync(`${backlogPath}.lock`);
log(`④ 锁残留 = ${lockResidue}`);

const pass = entries.length > 0 && inconsistent.length === 0 && merged?.status === 'agent_actionable' && !lockResidue;
log('');
log(`pass = ${pass}`);

const outPath = path.resolve('..', 'docs', 'review', 'round115-dogfood.txt');
writeFileSync(outPath, lines.join('\n') + '\n', 'utf8');
console.log(`痕迹已写: ${outPath}`);

rmSync(dir, { recursive: true, force: true });
delete process.env.CODELENS_DEFECT_BACKLOG;
process.exit(pass ? 0 : 1);
