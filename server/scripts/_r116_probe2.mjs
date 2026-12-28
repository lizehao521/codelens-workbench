/**
 * 轮 116 · 自用验用第 ② 步诊断：两次 finishRun 收尾后 rejected_tool 条目为何仍是 candidate？
 * 只读：打印条目详情 + 收尾里 defect 登记闸的实际调用形态。
 * 运行：node --import tsx scripts/_r116_probe2.mjs（cwd=server）
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'r116-probe2-'));
const backlogPath = path.join(dir, 'backlog.json');
writeFileSync(backlogPath, JSON.stringify({ entries: [] }, null, 2) + '\n', 'utf8');
process.env.CODELENS_DEFECT_BACKLOG = backlogPath;

const { finishRun } = await import('../src/services/agent/agent-finish.js');

function makeRunState() {
  return {
    runId: 'run-116-p2',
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
  try { return JSON.parse(readFileSync(backlogPath, 'utf8')).entries || []; } catch { return []; }
};

finishRun(makeCtx(makeRunState()), 'stop', 1, { promptTokens: 0, completionTokens: 0 });
for (let i = 0; i < 200 && readEntries().length === 0; i++) await new Promise((r) => setTimeout(r, 10));
await new Promise((r) => setTimeout(r, 120));

const entries = readEntries();
console.log('entries =', entries.length);
for (const e of entries) {
  console.log(JSON.stringify({
    id: e.id,
    status: e.status,
    defectCount: (e.defects ?? []).length,
    defects: (e.defects ?? []).map((d) => ({
      source: d.source, agentActionable: d.agentActionable, dedupKey: d.dedupKey, at: d.at,
    })),
  }, null, 1));
}

rmSync(dir, { recursive: true, force: true });
delete process.env.CODELENS_DEFECT_BACKLOG;
