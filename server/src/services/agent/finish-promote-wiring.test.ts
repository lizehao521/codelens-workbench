/**
 * 轮 114 · R114-C1 判据：`promoteAgentActionable` 必须被 run 收尾**真实调用**
 * ——「已写未接线」→「已接线」，接线后 candidate 条目才可能离开 candidate 态。
 *
 * 诊断（轮 114 双循环互审 · 未接线清单 A1；来源：轮 113 R113-C3 遗留 + 本轮探针 `_r114_probe.mjs`）：
 *   `defect-registrar.ts` 的 `promoteAgentActionable` 在仓库内**没有任何非测试调用方**
 *   （`_r114_probe.mjs` 实测：agent-finish.ts / work-proposal.* 命中 0）。
 *   `agent-finish.ts:131` 的 run 收尾缺陷登记闸只调 `writeToBacklog`，于是：
 *     · 登记的条目永远停在 `status='candidate'`，转正这一步从未发生；
 *     · 内循环的「agent_actionable」入口形同虚设（写了没人用）。
 *
 * 判据（可测、可红）：
 *   ① 静态接线：`agent-finish.ts` 导入并调用 `promoteAgentActionable`（非测试调用方存在）；
 *   ② 真行为：跑一次 finishRun（含一个 errors 条目）后，落盘 backlog 的条目状态是
 *      `agent_actionable`（不是 `candidate`）—— 证明接线后 promote 真的执行；
 *   ③ 对照组（证明 ② 的观测不是恒真）：同样构造 RunState 但只跑登记段
 *      （scanRunForDefects + writeToBacklog），条目状态仍是 `candidate`；
 *   ④ 隔离：run 收尾之后不留 `.lock` 残留（锁被回收）。
 *
 * 运行方式：npx vitest run src/services/agent/finish-promote-wiring.test.ts（cwd=server）
 * 预期结果：全绿；把 agent-finish 的 promote 调用删掉 → ① 红，② 红。
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { finishRun } from './agent-finish.js';
import { scanRunForDefects, writeToBacklog } from '../rsi/defect-registrar.js';
import type { RunStateData } from '../../types/run-state.js';

const FINISH_SRC = path.join(fileURLToPath(new URL('.', import.meta.url)), 'agent-finish.ts');

let dir = '';
let backlogPath = '';

function makeRunState(): RunStateData {
  return {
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
  } as unknown as RunStateData;
}

/** finishRun 的最小依赖面（runState 用桩：只回 RunStateData，写队列方法返回已决 Promise）。 */
function makeDeps(runState: RunStateData) {
  const noopAsync = async () => undefined;
  return {
    runState: {
      get: () => runState,
      stage: noopAsync,
      finish: async () => null,
    },
    checkpoint: undefined,
    sessions: {
      generateTitleFromFirstMessage: () => undefined,
      maybeUpdateSummary: () => undefined,
    },
    toolCalls: { listBySessionSince: () => [], listBySession: () => [] },
  } as unknown as Parameters<typeof finishRun>[0]['deps'];
}

function makeCtx(runState: RunStateData) {
  return {
    sse: {
      runId: 'run-1',
      emit: () => undefined,
      emitStage: () => undefined,
    },
    session: { id: 'sess-1', title: '新会话' },
    deps: makeDeps(runState),
    approvalService: { abortSession: () => undefined },
    reportedRuns: new Set<string>(),
    nonMeasureSessions: new Set<string>(),
    measureSampleCounts: new Map<string, number>(),
    maybeDepositLesson: () => undefined,
    emitTerminal: false,
  } as unknown as Parameters<typeof finishRun>[0];
}

/**
 * 收尾的缺陷登记段是 fire-and-forget（`void (() => {...})()`，设计上不阻断主流程），
 * 所以「读盘断言」必须等它真的落完 —— 否则读到的是空账本，红/绿都不成立。
 * 这里按 10ms 轮询，最多等 2s；超时后由断言自己报红（不静默通过）。
 */
const waitForEntry = async (): Promise<void> => {
  for (let i = 0; i < 200; i++) {
    try {
      const j = JSON.parse(readFileSync(backlogPath, 'utf8')) as { entries: unknown[] };
      if (Array.isArray(j.entries) && j.entries.length > 0) return;
    } catch { /* 文件可能正在被 rename 覆盖 */ }
    await new Promise((r) => setTimeout(r, 10));
  }
};

const entryStatus = (): string => {
  const j = JSON.parse(readFileSync(backlogPath, 'utf8')) as { entries: Array<{ status: string }> };
  return j.entries[0]!.status;
};

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'codelens-finish-promote-'));
  backlogPath = path.join(dir, 'backlog.json');
  writeFileSync(backlogPath, `${JSON.stringify({ entries: [] }, null, 2)}\n`, 'utf8');
  process.env.CODELENS_DEFECT_BACKLOG = backlogPath;
});

afterEach(() => {
  delete process.env.CODELENS_DEFECT_BACKLOG;
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
});

describe('R114-C1 · promoteAgentActionable 必须接进 run 收尾（已写未接线 → 已接线）', () => {
  it('① 静态接线：agent-finish.ts 导入并调用 promoteAgentActionable', () => {
    const src = readFileSync(FINISH_SRC, 'utf8');
    expect(src, 'agent-finish 未导入 promoteAgentActionable → 转正环节仍无人调用').toContain('promoteAgentActionable');
    expect(src, 'agent-finish 未调用 promoteAgentActionable').toMatch(/promoteAgentActionable\s*\(/);
  });

  it('② 真行为：一次 finishRun 之后，条目状态 = agent_actionable（不是 candidate）', async () => {
    const runState = makeRunState();
    finishRun(makeCtx(runState), 'stop', 1, { promptTokens: 0, completionTokens: 0 } as never);
    await waitForEntry();
    expect(existsSync(backlogPath), '收尾未落盘 backlog').toBe(true);
    expect(entryStatus()).toBe('agent_actionable');
  });

  it('③ 对照组：只跑登记段（不接转正）时条目仍是 candidate —— 观测手段不是恒真', () => {
    const { defects } = scanRunForDefects(makeRunState());
    writeToBacklog(defects, backlogPath);
    expect(entryStatus()).toBe('candidate');
  });

  it('④ 收尾之后不留 .lock 残留', async () => {
    const runState = makeRunState();
    finishRun(makeCtx(runState), 'stop', 1, { promptTokens: 0, completionTokens: 0 } as never);
    await waitForEntry();
    expect(existsSync(`${backlogPath}.lock`)).toBe(false);
  });
});
