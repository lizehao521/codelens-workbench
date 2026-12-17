/**
 * defect-registrar 单元测试
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { writeFileSync, readFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  scanRunForDefects,
  writeToBacklog,
  promoteAgentActionable,
  isAgentActionable,
  type DefectRecord,
  type DefectSource,
} from '../../services/rsi/defect-registrar.js';
import type { RunStateData } from '../../types/run-state.js';

const TEMP = fileURLToPath(new URL('../../../.temp', import.meta.url));
const BACKLOG = path.join(TEMP, 'test-backlog.json');

function makeRunState(overrides: Partial<RunStateData> = {}): RunStateData {
  return {
    runId: 'run-1',
    sessionId: 'sess-1',
    provider: 'custom',
    model: 'test',
    channel: 'react',
    startedAt: Date.now(),
    endedAt: null,
    status: 'running',
    finishReason: null,
    stages: [],
    tools: [],
    approvals: [],
    fileChanges: [],
    errors: [],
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
    ...overrides,
  };
}

describe('scanRunForDefects', () => {
  it('空 RunState → 零缺陷', () => {
    const { defects, stats } = scanRunForDefects(makeRunState());
    expect(defects).toHaveLength(0);
    expect(stats).toEqual({ errors: 0, degradedSlots: 0, rejectedTools: 0, uncaught: 0 });
  });

  it('errors → error 类型缺陷', () => {
    const state = makeRunState({
      errors: [{ code: 'UPSTREAM_TIMEOUT', kind: 'timeout', message: '上游超时', at: 1000 }],
    });
    const { defects } = scanRunForDefects(state);
    expect(defects).toHaveLength(1);
    expect(defects[0]!.source).toBe('error');
    expect(defects[0]!.severity).toBe('high');
    expect(defects[0]!.agentActionable).toBe(true);
  });

  it('degradedSlots → degraded_slot 类型缺陷', () => {
    const state = makeRunState({
      degradedSlots: [{ slot: 'refine', reason: '免费试用期间不可用' }],
    });
    const { defects } = scanRunForDefects(state);
    expect(defects).toHaveLength(1);
    expect(defects[0]!.source).toBe('degraded_slot');
    expect(defects[0]!.agentActionable).toBe(false);
  });

  it('rejected tools → rejected_tool 类型缺陷', () => {
    const state = makeRunState({
      tools: [{
        callId: 'c1', name: 'fs.write', iteration: 0, status: 'rejected',
        startedAt: 1000, durationMs: 10, risk: 'high', approvalMode: 'hard',
        effectReversible: false, resultSummary: null, errorCode: 'path_jail',
      }],
    });
    const { defects, stats } = scanRunForDefects(state);
    expect(defects).toHaveLength(1);
    expect(defects[0]!.source).toBe('rejected_tool');
    expect(stats.rejectedTools).toBe(1);
  });

  it('uncaught → critical 类型缺陷', () => {
    const { defects } = scanRunForDefects(makeRunState(), { uncaughtCount: 3 });
    expect(defects).toHaveLength(1);
    expect(defects[0]!.source).toBe('uncaught');
    expect(defects[0]!.severity).toBe('critical');
    expect(defects[0]!.agentActionable).toBe(false);
  });

  it('混合扫描 → 多类型缺陷', () => {
    const state = makeRunState({
      errors: [{ code: 'X', kind: 'error', message: 'err', at: 1 }],
      degradedSlots: [{ slot: 'reasoner', reason: 'no key' }],
      tools: [{
        callId: 'c', name: 'http.request', iteration: 0, status: 'rejected',
        startedAt: 1, durationMs: 1, risk: 'high', approvalMode: 'hard',
        effectReversible: false, resultSummary: null, errorCode: 'ssrf',
      }],
    });
    const { defects, stats } = scanRunForDefects(state, { uncaughtCount: 1 });
    expect(defects).toHaveLength(4);
    expect(stats.errors).toBe(1);
    expect(stats.degradedSlots).toBe(1);
    expect(stats.rejectedTools).toBe(1);
    expect(stats.uncaught).toBe(1);
  });
});

describe('writeToBacklog + dedup', () => {
  beforeEach(() => { if (existsSync(BACKLOG)) rmSync(BACKLOG, { recursive: true }); });
  afterEach(() => { if (existsSync(BACKLOG)) rmSync(BACKLOG, { recursive: true }); });

  it('写入 backlog → 新建 candidate 条目', () => {
    const { defects } = scanRunForDefects(makeRunState({
      errors: [{ code: 'X', kind: 'error', message: 'test error', at: 1 }],
    }));
    const written = writeToBacklog(defects, BACKLOG);
    expect(written.length).toBe(1);
    const backlog = JSON.parse(readFileSync(BACKLOG, 'utf8'));
    expect(backlog.entries).toHaveLength(1);
    expect(backlog.entries[0].status).toBe('candidate');
    expect(backlog.entries[0].defects).toHaveLength(1);
  });

  it('去重：同一 dedupKey 并入既有条目', () => {
    const { defects } = scanRunForDefects(makeRunState({
      errors: [{ code: 'X', kind: 'error', message: 'same error', at: 1 }],
    }));
    writeToBacklog(defects, BACKLOG);
    // 第二次扫描同一错误 → 去重并入
    const { defects: defects2 } = scanRunForDefects(makeRunState({
      errors: [{ code: 'X', kind: 'error', message: 'same error', at: 2 }],
    }));
    const written2 = writeToBacklog(defects2, BACKLOG);
    const backlog = JSON.parse(readFileSync(BACKLOG, 'utf8'));
    expect(backlog.entries).toHaveLength(1); // 同一场景只一条
    expect(backlog.entries[0].defects).toHaveLength(2); // 两次并入
  });
});

describe('promoteAgentActionable', () => {
  beforeEach(() => { if (existsSync(BACKLOG)) rmSync(BACKLOG, { recursive: true }); });
  afterEach(() => { if (existsSync(BACKLOG)) rmSync(BACKLOG, { recursive: true }); });

  it('candidate + agentActionable=true → agent_actionable', () => {
    const { defects } = scanRunForDefects(makeRunState({
      errors: [{ code: 'X', kind: 'error', message: 'test', at: 1 }],
    }));
    writeToBacklog(defects, BACKLOG);
    const promoted = promoteAgentActionable(BACKLOG);
    expect(promoted).toBe(1);
    const backlog = JSON.parse(readFileSync(BACKLOG, 'utf8'));
    expect(backlog.entries[0].status).toBe('agent_actionable');
  });

  it('candidate + 全 agentActionable=false → 不提升', () => {
    const { defects } = scanRunForDefects(makeRunState({
      degradedSlots: [{ slot: 'refine', reason: 'no key' }],
    }));
    writeToBacklog(defects, BACKLOG);
    const promoted = promoteAgentActionable(BACKLOG);
    expect(promoted).toBe(0);
    const backlog = JSON.parse(readFileSync(BACKLOG, 'utf8'));
    expect(backlog.entries[0].status).toBe('candidate');
  });
});

// NEW40 B-6：agentActionable 策略表驱动判据——每类 defect kind → 期望值，策略不得漂移。
describe('agentActionable 策略（NEW40 B-6）', () => {
  const CASES: ReadonlyArray<{ source: DefectSource; errorKind?: string; expected: boolean; why: string }> = [
    { source: 'error', errorKind: 'error', expected: true, why: '上游错误可自动重试/换法' },
    { source: 'error', errorKind: 'timeout', expected: true, why: '超时可自动重试' },
    { source: 'error', errorKind: 'degraded', expected: false, why: '降级需人配 Key' },
    { source: 'error', errorKind: 'retry', expected: false, why: '重试中不标可自动修' },
    { source: 'error', errorKind: undefined, expected: false, why: '缺 kind 不放行' },
    { source: 'degraded_slot', expected: false, why: '槽位降级需人配置' },
    { source: 'rejected_tool', expected: false, why: '网关拦对了，人关注' },
    { source: 'uncaught', expected: false, why: '进程级必须人修' },
  ];

  it('表驱动：每类 kind → 期望值', () => {
    for (const c of CASES) expect(isAgentActionable(c.source, c.errorKind)).toBe(c.expected);
  });

  it('扫描结果与策略函数咬合（error/timeout 可自动修，其余推给人）', () => {
    const state = makeRunState({
      errors: [
        { code: 'E', kind: 'error', message: 'e', at: 1 },
        { code: 'T', kind: 'timeout', message: 't', at: 2 },
        { code: 'D', kind: 'degraded', message: 'd', at: 3 },
      ],
    });
    const { defects } = scanRunForDefects(state, { uncaughtCount: 1 });
    expect(defects.filter((d) => d.agentActionable)).toHaveLength(2);
    expect(defects).toHaveLength(4);
  });
});
