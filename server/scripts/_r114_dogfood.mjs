/**
 * 轮 114 自用验用（R114-C1 · 接线单）：走**真实模块入口**跑一次 run 收尾，
 * 看缺陷登记闸落盘后条目是否真的离开 candidate 态（接线前它永远停在 candidate）。
 *
 * 全程只用 mkdtemp 临时账本（env CODELENS_DEFECT_BACKLOG 注入），不碰 .self-upgrade/。
 * 运行：node --import tsx server/scripts/_r114_dogfood.mjs（cwd=server）
 * 痕迹：docs/review/round114-dogfood.txt
 */
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = mkdtempSync(path.join(tmpdir(), 'r114-dogfood-'));
const backlog = path.join(dir, 'backlog.json');
writeFileSync(backlog, `${JSON.stringify({ entries: [] }, null, 2)}\n`, 'utf8');
process.env.CODELENS_DEFECT_BACKLOG = backlog;

const { finishRun } = await import('../src/services/agent/agent-finish.ts');

const runState = {
  runId: 'dogfood-run-1', sessionId: 'sess-1', provider: 'custom', model: 'test', channel: 'react',
  startedAt: 1, endedAt: null, status: 'running', finishReason: null,
  stages: [], tools: [], approvals: [], fileChanges: [],
  // 一条「上游错误」→ isAgentActionable('error','error')=true → 可被转正
  errors: [{ code: 'UPSTREAM_TIMEOUT', kind: 'error', message: '上游无响应', at: 1 }],
  degradedSlots: [], budget: null, budgetAdjustments: [], cutoff: null,
  cost: {
    promptTokens: 0, completionTokens: 0, reviewPromptTokens: 0, reviewCompletionTokens: 0, durationMs: 0,
    refinePromptTokens: 0, refineCompletionTokens: 0, refineCalls: 0, refineDurationMs: 0,
    reasonerPromptTokens: 0, reasonerCompletionTokens: 0, reasonerCalls: 0, reasonerDurationMs: 0,
    reasonerDegraded: false,
  },
};

const ctx = {
  sse: { runId: 'dogfood-run-1', emit: () => undefined, emitStage: () => undefined },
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
};

const before = JSON.parse(readFileSync(backlog, 'utf8')).entries.length;

finishRun(ctx, 'stop', 1, { promptTokens: 0, completionTokens: 0 });

// 收尾登记段是 fire-and-forget，等它落完
for (let i = 0; i < 200; i++) {
  const n = JSON.parse(readFileSync(backlog, 'utf8')).entries.length;
  if (n > before) break;
  await new Promise((r) => setTimeout(r, 10));
}

const entries = JSON.parse(readFileSync(backlog, 'utf8')).entries;
const statuses = {};
for (const e of entries) statuses[e.status] = (statuses[e.status] ?? 0) + 1;

const result = {
  backlogPath: backlog,
  entriesBefore: before,
  entriesAfter: entries.length,
  statuses,
  lockResidue: existsSync(`${backlog}.lock`),
  firstDefectSymptom: entries[0]?.defects?.[0]?.symptom ?? null,
  pass: entries.length === 1 && entries[0].status === 'agent_actionable' && !existsSync(`${backlog}.lock`),
};

console.log(JSON.stringify(result, null, 1));

const trace = [
  '轮 114 自用验用（R114-C1）· promoteAgentActionable 已接进 run 收尾',
  `命令: node --import tsx server/scripts/_r114_dogfood.mjs（cwd=server）`,
  `模块入口: src/services/agent/agent-finish.ts → finishRun（真实调用链，非测试内 import）`,
  `临时账本: ${backlog}（env CODELENS_DEFECT_BACKLOG 注入，未碰 .self-upgrade/）`,
  `读数: ${JSON.stringify(result)}`,
  `痕迹位置: docs/review/round114-dogfood.txt`,
  `判据: 接线前条目停在 status=candidate（promoteAgentActionable 全仓无调用方）；接线后 = agent_actionable`,
].join('\n');

writeFileSync(
  fileURLToPath(new URL('../../docs/review/round114-dogfood.txt', import.meta.url)),
  `${trace}\n`,
  'utf8',
);

process.exit(result.pass ? 0 : 1);
