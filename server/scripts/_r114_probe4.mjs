/**
 * 轮 114 诊断探针 4：finishRun 的登记段到底同步落完没有（时序定位，只读 + mkdtemp）。
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'r114-probe4-'));
const backlog = path.join(dir, 'backlog.json');
const reset = () => writeFileSync(backlog, `${JSON.stringify({ entries: [] }, null, 2)}\n`, 'utf8');
reset();
process.env.CODELENS_DEFECT_BACKLOG = backlog;

const { finishRun } = await import('../src/services/agent/agent-finish.ts');
const { scanRunForDefects, writeToBacklog } = await import('../src/services/rsi/defect-registrar.ts');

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

const status = () => {
  const j = JSON.parse(readFileSync(backlog, 'utf8'));
  return { count: j.entries.length, status: j.entries[0]?.status ?? '(none)' };
};

// ① 只跑登记段（对照组，判据 ③ 同形）
reset();
writeToBacklog(scanRunForDefects(runState).defects, backlog);
const onlyRegister = status();

// ② finishRun，紧接着同步读（判据 ② 原形）
reset();
const mkCtx = () => ({
  sse: { runId: 'run-1', emit: () => undefined, emitStage: () => undefined },
  session: { id: 'sess-1', title: '新会话' },
  deps: {
    runState: { get: () => runState, stage: async () => undefined, finish: async () => null },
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
finishRun(mkCtx(), 'stop', 1, { promptTokens: 0, completionTokens: 0 });
const immediately = status();
await new Promise((r) => setTimeout(r, 200));
const after200ms = status();

// ③ 第二次 finishRun 同一 runId（reportedRuns 去重）—— 复用同一 ctx 再看一次
reset();
const sharedCtx = mkCtx();
finishRun(sharedCtx, 'stop', 1, { promptTokens: 0, completionTokens: 0 });
const second = status();

console.log(JSON.stringify({ onlyRegister, immediately, after200ms, second }, null, 1));
