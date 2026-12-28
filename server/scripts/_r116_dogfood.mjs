/**
 * 轮 116 · 自用验用（§2 自用定义：经 CodeLens 自身入口真实调用一次并留痕）。
 *
 * 入口：`finishRun`（server/src/services/agent/agent-finish.ts）——**真实 run 收尾**，
 *   走 R114-C1 接的缺陷登记闸（writeToBacklog + promoteAgentActionable）。
 *
 * 验 R116-C1：**转正判据只看本次并入的缺陷**。
 *   构造两个 run 的收尾（同一 dedupKey 场景）：
 *     ① 第一次收尾：errors 里有 kind='error'（agentActionable=true）→ 新建条目（candidate）
 *        + promoteAgentActionable 转正 → agent_actionable。
 *     ② 第二次收尾：并入一条 **agentActionable=false** 的缺陷（rejected tool）→ 状态必须仍是
 *        agent_actionable（不降级，R115-C1 判据 ④ 已钉）。
 *   再加一条**对照**：直接走 `writeToBacklog`（不经收尾）——
 *     a) 新建条目（含 actionable 缺陷）→ 仍是 candidate（既有契约）；
 *     b) 再并入**非 actionable** 缺陷 → 必须**仍是 candidate**（R116-C1 本单的命门）；
 *     c) 再并入 actionable 缺陷 → 转正 agent_actionable（R115-C1 不变式不回归）。
 *
 * 运行：node --import tsx scripts/_r116_dogfood.mjs（cwd=server）
 * 痕迹：docs/review/round116-dogfood.txt
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'r116-dogfood-'));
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

log('# 轮 116 · 自用验用（R116-C1 · 转正判据只看本次并入的缺陷）');
log(`临时账本: ${backlogPath}`);
log('入口: server/src/services/agent/agent-finish.ts → finishRun（真实 run 收尾）');
log('');

function makeRunState(withError) {
  return {
    runId: `run-116-${withError ? 'a' : 'b'}`,
    sessionId: 'sess-116',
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
    errors: withError ? [{ code: 'UPSTREAM', kind: 'error', message: 'boom', at: 2 }] : [],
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
function makeCtx(runState) {
  return {
    sse: { runId: runState.runId, emit: () => undefined, emitStage: () => undefined },
    session: { id: 'sess-116', title: '新会话' },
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
}

const readEntries = () => {
  try {
    const j = JSON.parse(readFileSync(backlogPath, 'utf8'));
    return Array.isArray(j.entries) ? j.entries : [];
  } catch {
    return [];
  }
};

const waitFor = async (predicate, label) => {
  for (let i = 0; i < 200; i++) {
    if (predicate()) return true;
    await new Promise((r) => setTimeout(r, 10));
  }
  log(`  (等待超时: ${label})`);
  return false;
};

// ① 第一次收尾（含 error 类缺陷 → actionable）
finishRun(makeCtx(makeRunState(true)), 'stop', 1, { promptTokens: 0, completionTokens: 0 });
await waitFor(() => readEntries().length > 0, '第一次收尾落盘');
const after1 = readEntries();
log(`① finishRun（含 error 缺陷）→ 条目数 = ${after1.length}`);
log(`   状态分布 = ${JSON.stringify(after1.reduce((a, e) => { a[e.status] = (a[e.status] || 0) + 1; return a; }, {}))}`);

// ② 第二次收尾：并入**非 actionable** 缺陷（degraded_slot：agentActionable=false，
//    dedupKey = `degraded_slot:<slot>:<reason>`；与 error 条目 dedupKey 不同 → 新建 candidate）
const beforeCount = after1.length;
finishRun(makeCtx(makeRunState(true)), 'stop', 1, { promptTokens: 0, completionTokens: 0 });
await new Promise((r) => setTimeout(r, 150)); // 等 fire-and-forget 登记段落盘（去重命中时不新增条目）
const after2 = readEntries();
log(`② 第二次收尾 → 条目数 ${beforeCount} → ${after2.length}`);
log(`   状态分布 = ${JSON.stringify(after2.reduce((a, e) => { a[e.status] = (a[e.status] || 0) + 1; return a; }, {}))}`);

// ②b 关键对照（R116-C1 的命门走真实收尾路径）：
//     并入**非 actionable** 缺陷到含 actionable 事实的 candidate 条目 → 状态不得被谎报转正
//     （dedupKey 复用 error 条目的键：第二次收尾产生的 error 条目，再并一条非 actionable 缺陷）
const errorEntry = after2.find((e) => (e.defects ?? []).some((d) => d.dedupKey?.startsWith('error:')));
const errorEntryStatusBefore = errorEntry?.status;
writeToBacklog([{
  id: 'df-dogfood-non',
  source: 'rejected_tool',
  severity: 'low',
  symptom: 'rejected',
  location: 'run',
  evidence: 'UPSTREAM: boom',
  agentActionable: false,
  at: 3,
  dedupKey: 'error:run:UPSTREAM: boom', // 与 error 条目同一 dedupKey → 命中并入分支
}], backlogPath);
const after2b = readEntries();
const merged2b = after2b.find((e) => (e.defects ?? []).some((d) => d.dedupKey === 'error:run:UPSTREAM: boom'));
log(`②b 并入非 actionable 缺陷到 error 条目（同一 dedupKey）→ status = ${merged2b?.status}`);
log(`    缺陷数 = ${(merged2b?.defects ?? []).length}，含 actionable = ${(merged2b?.defects ?? []).some((d) => d.agentActionable)}`);
log(`    期望：不被降级（原 ${errorEntryStatusBefore} → 仍 agent_actionable）`);

// ③ 对照：writeToBacklog 的「新建 → 并入非 actionable → 并入 actionable」三步
const mk = (over) => ({
  id: `df-${Math.random().toString(36).slice(2, 8)}`,
  source: 'error', severity: 'high', symptom: 's', location: 'run',
  evidence: 'E: x', agentActionable: true, at: 10, dedupKey: 'dogfood:r116',
  ...over,
});
writeToBacklog([mk({ id: 'df-new' })], backlogPath);
const e3a = readEntries().find((e) => (e.defects ?? []).some((d) => d.dedupKey === 'dogfood:r116'));
log(`③a 新建（含 actionable 缺陷）→ status = ${e3a?.status}（既有契约：新建永不转正）`);

writeToBacklog([mk({ id: 'df-non', agentActionable: false, source: 'rejected_tool', at: 11 })], backlogPath);
const e3b = readEntries().find((e) => (e.defects ?? []).some((d) => d.dedupKey === 'dogfood:r116'));
log(`③b 并入**非 actionable** 缺陷 → status = ${e3b?.status}（命门：必须仍是 candidate）`);
log(`    缺陷数 = ${(e3b?.defects ?? []).length}`);

writeToBacklog([mk({ id: 'df-act', agentActionable: true, at: 12 })], backlogPath);
const e3c = readEntries().find((e) => (e.defects ?? []).some((d) => d.dedupKey === 'dogfood:r116'));
log(`③c 并入 actionable 缺陷 → status = ${e3c?.status}（R115-C1 不变式：必须 agent_actionable）`);

// ④ 锁残留
const lockResidue = existsSync(`${backlogPath}.lock`);
log(`④ 锁残留 = ${lockResidue}`);

const pass =
  after1.length > 0
  && merged2b?.status === 'agent_actionable'
  && e3a?.status === 'candidate'
  && e3b?.status === 'candidate'
  && e3c?.status === 'agent_actionable'
  && !lockResidue;
log('');
log(`pass = ${pass}`);

const outPath = path.resolve('..', 'docs', 'review', 'round116-dogfood.txt');
writeFileSync(outPath, lines.join('\n') + '\n', 'utf8');
console.log(`痕迹已写: ${outPath}`);

rmSync(dir, { recursive: true, force: true });
delete process.env.CODELENS_DEFECT_BACKLOG;
process.exit(pass ? 0 : 1);
