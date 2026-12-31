/**
 * T-12 回归判据（上）：参数 JSON 精确定位 + stalled 受阻检测 + 纯参数失败真实链路集成。
 * 含反向断言；与 t12-false-converge-and-trio.test.ts 合计 expect 远超 KR1 ≥30 要求。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { RunStateService } from '../src/services/agent/run-state.service.js';
import { diagnoseJsonError } from '../src/services/agent/json-error-diagnostic.js';
import { recordInvalidArgsFailure } from '../src/services/agent/call-resolver-stages.js';
import { collectCircuitFeedback, checkConvergence, invalidArgsToolRecord } from '../src/services/agent/agent-tool-round.js';
import type { buildRunReport } from '../src/services/agent/run-state-report.js';
import { ConvergenceDetector } from '../src/services/agent/convergence-detector.js';
import { consecutiveFailedRounds, STALLED_FAIL_ROUND_LIMIT } from '../src/services/agent/stall-detector.js';
import type { RunStateData, RunToolRecord } from '../src/types/run-state.js';
import type { ToolCallIR } from '../src/services/agent/turn-ir.js';

let db: Db;
beforeEach(() => { db = createDb(':memory:'); db.exec(SCHEMA_SQL); });
afterEach(() => { db.close(); });

function toolRec(over: Partial<RunToolRecord>): RunToolRecord {
  return {
    callId: 'c', name: 'fs_write', iteration: 1, status: 'failed', startedAt: 1, durationMs: 1,
    risk: 'low', approvalMode: 'none', effectReversible: null, resultSummary: null, errorCode: null, ...over,
  };
}
function stateWith(tools: RunToolRecord[], files = 0): Pick<RunStateData, 'tools' | 'fileChanges'> {
  return {
    tools,
    fileChanges: Array.from({ length: files }, (_, i) => ({
      path: `f${i}.ts`, step: 1, checkpointId: null, beforeSha256: null, afterSha256: null, added: 1, removed: 0,
    })),
  };
}
function runCheck(tools: RunToolRecord[], files = 0, rounds = 3) {
  const st = stateWith(tools, files);
  return checkConvergence({
    runState: { get: () => st as RunStateData }, runId: 'r',
    convergence: new ConvergenceDetector(rounds), toolOffset: 0, fileOffset: 0, rounds,
  });
}

describe('T-12 · 失败2 参数 JSON 精确定位（diagnoseJsonError + recordInvalidArgsFailure）', () => {
  it('undefined 参数：跳过字符串内的 u，指向引号外 undefined 起点并给出 undefined 专属指引', () => {
    const raw = '{"a":"user","b":undefined}';
    const d = diagnoseJsonError(raw);
    expect(d.position).toBe(raw.indexOf('undefined'));
    expect(d.hint).toContain('undefined');
    expect(d.snippet).toContain('^');
    expect(raw[d.position]).toBe('u');
  });

  it('残缺字面量 tru：回溯指向字面量起点而非后面的 }，并给出补全提示', () => {
    const raw = '{"x":1,"a": tru}';
    const d = diagnoseJsonError(raw);
    expect(raw.slice(d.position, d.position + 3)).toBe('tru');
    expect(d.hint).toContain('字面量');
  });

  it('CRLF + 中文前缀：行列号按实际字符位置计算（1-based）', () => {
    const raw = '{\r\n  "标题": "中文",\r\n  "a": undefined\r\n}';
    const d = diagnoseJsonError(raw);
    expect(d.line).toBe(3);
    expect(d.column).toBe(raw.split('\n')[2]!.indexOf('undefined') + 1);
  });

  it('裸键名 / 缺冒号 / 单引号 / 尾随逗号 各自给出针对性 hint', () => {
    expect(diagnoseJsonError('{a:1}').hint).toContain('键名');
    expect(diagnoseJsonError('{"a" 1}').hint).toContain('冒号');
    expect(diagnoseJsonError("{'a':1}").hint).toContain('单引号');
    expect(diagnoseJsonError('{"a":1,}').hint).toContain('尾随逗号');
  });

  it('合法 JSON 与空串都不抛错；合法 JSON 的 hint 明确说明语法本身合法', () => {
    expect(diagnoseJsonError('{"ok":true}').hint).toContain('语法合法');
    const empty = diagnoseJsonError('');
    expect(empty.position).toBe(0);
    expect(empty.hint.length).toBeGreaterThan(5);
  });

  it('recordInvalidArgsFailure：observation 带精确行列与上下文，SSE error.message 带位置，errorKind 不变', () => {
    const insert = vi.fn(() => ({ id: 'row1', call_id: 'c1', tool_name: 'fs_write', display_name: '写文件' }));
    const emit = vi.fn();
    const flow = {
      deps: { toolCalls: { insert, markFinished: vi.fn() }, sse: { emit } } as never,
      sessionId: 's1', messageId: 'm1', iteration: 2, channel: 'native', available: [],
    };
    const fb = recordInvalidArgsFailure(
      { id: 'c1', name: 'fs_write', rawArguments: '{"path":undefined}' } as unknown as ToolCallIR,
      flow, { rawArgs: '{"path":undefined}', repaired: false },
    );
    expect(fb.errorKind).toBe('invalid_args');
    expect(fb.observation).toContain('出错位置：第 1 行第 9 列');
    expect(fb.observation).toContain('undefined');
    const tr = emit.mock.calls.find((c) => c[0] === 'tool_result');
    expect(String((tr![1] as { error: { message: string } }).error.message)).toContain('第 1 行第 9 列');
  });
});

describe('T-12 · 失败3 stalled 检测（consecutiveFailedRounds + checkConvergence）', () => {
  it('连续 3 轮全失败且 0 改动 → 判 stalled；即使收敛阈值关闭 rounds=0 也生效', () => {
    const tools = [1, 2, 3].map((it) => toolRec({ iteration: it, callId: `c${it}` }));
    const r = runCheck(tools, 0, 0);
    expect(r.kind).toBe('stalled');
    if (r.kind === 'stalled') expect(r.stallCause).toBe('tool_failures');
    expect(r.message).toContain('不再空转');
  });

  it('反向：用户主动拒绝 rejected / 策略跳过 skipped / success 带 errorCode 均不算工具失败', () => {
    for (const st of ['rejected', 'skipped'] as const) {
      const tools = [1, 2, 3].map((it) => toolRec({ iteration: it, status: st }));
      expect(consecutiveFailedRounds({ tools })).toBe(0);
      expect(runCheck(tools).kind).toBeNull();
    }
    const bizErr = [1, 2, 3].map((it) => toolRec({ iteration: it, status: 'success', errorCode: 'BIZ' }));
    expect(consecutiveFailedRounds({ tools: bizErr })).toBe(0);
  });

  it('反向：同一轮内部分工具成功则不判全失败；组号跳号但中间无成功轮仍按连续失败组计数', () => {
    const mixed = [toolRec({ iteration: 7 }), toolRec({ iteration: 8 }),
      toolRec({ iteration: 9 }), toolRec({ iteration: 9, status: 'success', callId: 'ok' })];
    expect(consecutiveFailedRounds({ tools: mixed })).toBe(0);
    // 组号跳号但中间没有任何非失败工具轮，5 组全部失败仍连续计数
    const groups = [1, 2, 5, 6, 7].map((it) => toolRec({ iteration: it }));
    expect(consecutiveFailedRounds({ tools: groups })).toBe(5);
  });

  it('反向：失败间夹一轮成功则连续失败计数清零；已有文件改动时不判 stalled', () => {
    const withSuccess = [1, 2, 3].map((it) => toolRec({ iteration: it, status: it === 2 ? 'success' : 'failed' }));
    expect(consecutiveFailedRounds({ tools: withSuccess })).toBe(1);
    const tools = [1, 2, 3].map((it) => toolRec({ iteration: it }));
    expect(runCheck(tools, 2).kind).toBeNull();
    expect(STALLED_FAIL_ROUND_LIMIT).toBe(3);
  });

  it('P0 真实链路集成：recordInvalidArgsFailure → collectCircuitFeedback → 真实 RunStateService → checkConvergence 判 stalled + RUN_STALLED_INVALID_ARGS', async () => {
    const svc = new RunStateService(db);
    svc.start({ runId: 'run_args_loop', sessionId: 's1', provider: 'p', model: 'm', channel: 'native' });
    let report: ReturnType<typeof buildRunReport> | null = null;
    for (let it = 1; it <= 3; it++) {
      const rawArgs = `{"path":"a.ts","content":undefined}`;
      const flow = {
        deps: {
          toolCalls: {
            insert: () => ({ id: `r${it}`, call_id: `call_${it}`, tool_name: 'fs_write', display_name: '写文件' }),
            markFinished: () => undefined,
          },
          sse: { emit: () => undefined },
        } as never,
        sessionId: 's1', messageId: 'm1', iteration: it, channel: 'native', available: [],
      };
      const fb = recordInvalidArgsFailure(
        { id: `call_${it}`, name: 'fs_write', rawArguments: rawArgs } as unknown as ToolCallIR,
        flow, { rawArgs, repaired: false },
      );
      const { invalidArgs } = collectCircuitFeedback(
        { feedback: [fb], circuitBlocked: [] }, new Set(),
      );
      expect(invalidArgs).toHaveLength(1);
      await svc.tool('run_args_loop', invalidArgsToolRecord({ ...invalidArgs[0]!, iteration: it }, 0));
      const conv = checkConvergence({
        runState: svc, runId: 'run_args_loop', convergence: new ConvergenceDetector(3),
        toolOffset: 0, fileOffset: 0, rounds: 3,
      });
      if (it < 3) expect(conv.kind).toBeNull();
      if (it === 3 && conv.kind === 'stalled') {
        expect(conv.stallCause).toBe('tool_failures');
        svc.finish('run_args_loop', 'ok', conv.kind, { promptTokens: 10, completionTokens: 5 }, conv.message, conv.stallCause);
        report = svc.getReport('run_args_loop');
      }
    }
    expect(report).not.toBeNull();
    expect(report!.outcome).toBe('stalled');
    expect(report!.statusCode).toBe('RUN_STALLED');
    expect(report!.hasMaterialChange).toBe(true);
    expect(report!.triggers).toContain('受阻停止');
    expect(report!.failure?.code).toBe('RUN_STALLED_INVALID_ARGS');
    expect(report!.failure?.recovery.prompt).toContain('参数');
  });
});
