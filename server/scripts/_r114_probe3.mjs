/**
 * 轮 114 诊断探针 3：② 红因定位 —— 隔离「桩 get 同步 vs 真实服务」与「await 时序」两个变量。
 * 只读 + 只写 mkdtemp 临时目录。
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'r114-probe3-'));
const backlog = path.join(dir, 'backlog.json');
writeFileSync(backlog, `${JSON.stringify({ entries: [] }, null, 2)}\n`, 'utf8');
process.env.CODELENS_DEFECT_BACKLOG = backlog;

const { finishRun } = await import('../src/services/agent/agent-finish.ts');

const runState = {
  runId: 'run-1', sessionId: 'sess-1', provider: 'custom', model: 'test', channel: 'react',
  startedAt: 1, endedAt: null, status: 'running', finishReason: null,
  stages: [], tools: [], approvals: [], fileChanges: [],
  errors: [{ code: 'UPSTREAM', kind: 'error', message: 'boom', at: 1 }],
  degradedSlots: [], budget: null, budgetAdjustments: [], cutoff: null,
  cost: {
    promptTokens: 0, completionTokens: 0, reviewPromptTokens: 0, reviewCompletionTokens: 0, durationMs: 0,
    refinePromptTokens: 0, refineCompletionTokens: 0, refineCalls: 0, refineDurationMs: 0,
    reasonerPromptTokens: 0, reasonerCompletionTokens: 0, reasonerCalls: 0, reasonerDurationMs: 0,
    reasonerDegraded: false,
  },
};

const mkCtx = (getFn) => ({
  sse: { runId: 'run-1', emit: () => undefined, emitStage: () => undefined },
  session: { id: 'sess-1', title: '新会话' },
  deps: {
    runState: { get: getFn, stage: async () => undefined, finish: async () => null },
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
});

// A：同步桩 get（与判据 ② 同形）
finishRun(mkCtx(() => runState), 'stop', 1, { promptTokens: 0, completionTokens: 0 });
const a = JSON.parse(readFileSync(backlog, 'utf8')).entries;

// B：真实服务的 get 是 Promise（async），用 async 桩复刻
writeFileSync(backlog, `${JSON.stringify({ entries: [] }, null, 2)}\n`, 'utf8');
finishRun(mkCtx(async () => runState), 'stop', 1, { promptTokens: 0, completionTokens: 0 });
await new Promise((r) => setTimeout(r, 50));
const b = JSON.parse(readFileSync(backlog, 'utf8')).entries;

console.log(JSON.stringify({
  A_syncStub: { count: a.length, status: a[0]?.status ?? '(none)' },
  B_asyncStub: { count: b.length, status: b[0]?.status ?? '(none)' },
}, null, 1));
