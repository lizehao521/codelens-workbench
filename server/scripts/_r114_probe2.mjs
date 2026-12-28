/**
 * 轮 114 诊断探针 2：② 为何仍红 —— 定位 finishRun 里的登记段到底往哪个文件写了。
 * 只读 + 只写 mkdtemp 临时目录，不碰仓库任何业务文件。
 */
import { mkdtempSync, readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.resolve(HERE, '..');

const dir = mkdtempSync(path.join(tmpdir(), 'r114-probe2-'));
const backlog = path.join(dir, 'backlog.json');
writeFileSync(backlog, `${JSON.stringify({ entries: [] }, null, 2)}\n`, 'utf8');
process.env.CODELENS_DEFECT_BACKLOG = backlog;

const { finishRun } = await import('../src/services/agent/agent-finish.ts');

const runState = {
  runId: 'run-1',
  sessionId: 'sess-1',
  provider: 'custom',
  model: 'test',
  channel: 'react',
  startedAt: 1,
  endedAt: null,
  status: 'running',
  finishReason: null,
  stages: [],
  tools: [],
  approvals: [],
  fileChanges: [],
  errors: [{ code: 'UPSTREAM', kind: 'error', message: 'boom', at: 1 }],
  degradedSlots: [],
  budget: null,
  budgetAdjustments: [],
  cutoff: null,
  cost: {
    promptTokens: 0, completionTokens: 0, reviewPromptTokens: 0, reviewCompletionTokens: 0, durationMs: 0,
    refinePromptTokens: 0, refineCompletionTokens: 0, refineCalls: 0, refineDurationMs: 0,
    reasonerPromptTokens: 0, reasonerCompletionTokens: 0, reasonerCalls: 0, reasonerDurationMs: 0,
    reasonerDegraded: false,
  },
};

const noopAsync = async () => undefined;
const ctx = {
  sse: { runId: 'run-1', emit: () => undefined, emitStage: () => undefined },
  session: { id: 'sess-1', title: '新会话' },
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

const before = readFileSync(backlog, 'utf8');
finishRun(ctx, 'stop', 1, { promptTokens: 0, completionTokens: 0 });
const after = readFileSync(backlog, 'utf8');
const entries = JSON.parse(after).entries;

console.log(JSON.stringify({
  envSet: process.env.CODELENS_DEFECT_BACKLOG,
  dirListing: readdirSync(dir),
  changed: before !== after,
  entryCount: entries.length,
  firstStatus: entries[0]?.status ?? '(none)',
  firstEntry: entries[0] ?? null,
  backlogPathExists: existsSync(backlog),
}, null, 1));
