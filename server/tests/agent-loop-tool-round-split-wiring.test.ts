/**
 * agent-loop.service.ts 拆分接线判据（R148-T3-C3 · attribution=human）：
 *  - executeToolRound 实现体迁到 agent-loop-tool-round.ts 后，返回协议与 finish 调用逐参保持；
 *  - 熔断已报告分支：return { terminated: true } 且 host.finish 收到 circuit_open 全参；
 *  - 主服务保留同名私有方法并委托（静态：import + 宿主绑定 deps/finish/recordSpan）。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { executeToolRound } from '../src/services/agent/agent-loop-tool-round.js';

describe('agent-loop 工具轮拆分接线（R148-T3-C3）', () => {
  it('已报告过的熔断工具 → terminated=true 且 host.finish 收到 circuit_open 全参', async () => {
    const finish = vi.fn();
    const recordSpan = vi.fn();
    const session = { id: 's-c3' } as never;
    const bumpCounters = vi.fn();
    let inserted: Record<string, unknown> | undefined;
    const host = {
      deps: {
        runState: undefined,
        checkpoint: undefined,
        toolCalls: undefined,
        messages: {
          insert: (row: Record<string, unknown>) => {
            inserted = row;
            return { id: 7, tokens: 3 };
          },
        },
        sessions: { bumpCounters },
      },
      finish,
      recordSpan,
    } as never;
    const sse = {} as never;
    const usage = { promptTokens: 1, completionTokens: 1 };
    const turn = {
      text: '',
      reasoning: '',
      toolCalls: [{ id: 'call-1', name: 'fs.write', arguments: {}, rawArguments: '' }],
      usage,
    } as never;
    const budget = { iteration: 3, tokenBudget: 1000, startedAt: 555, toolCallsUsed: 0, aborted: false } as never;
    const resolved = await executeToolRound(host, {
      sse,
      session,
      turn,
      budget,
      runId: 'r-c3',
      channel: 'native' as never,
      turnSignal: new AbortController().signal,
      resolver: { resolve: async () => ({ items: [], feedback: [], circuitBlocked: ['fs.write'] }) } as never,
      executor: {} as never,
      breaker: {} as never,
      detector: {} as never,
      convergence: {} as never,
      reportedCircuit: new Set<string>(['fs.write']),
      review: undefined,
      reviewCtx: {} as never,
      traceId: null,
      usage,
      firstTokenMs: () => 12,
    });
    expect(resolved).toEqual({ terminated: true });
    expect(inserted?.role).toBe('assistant');
    expect(bumpCounters).toHaveBeenCalledWith('s-c3', 1, 3);
    expect(finish).toHaveBeenCalledTimes(1);
    expect(finish).toHaveBeenCalledWith(
      sse,
      session,
      'circuit_open',
      3,
      usage,
      '工具 fs.write 已熔断，任务中止',
      undefined,
      1000,
      12,
      undefined,
      555,
    );
    expect(recordSpan).not.toHaveBeenCalled();
  });

  it('主服务保留同名私有方法并委托新模块（防「建了模块没接线」）', () => {
    const src = readFileSync(path.resolve(process.cwd(), 'src/services/agent/agent-loop.service.ts'), 'utf8');
    expect(src).toContain("import { executeToolRound, type ToolRoundParams } from './agent-loop-tool-round.js';");
    expect(src).toContain('private async executeToolRound(p: ToolRoundParams): Promise<{ terminated: boolean }> {');
    expect(src).toContain('{ deps: this.deps, finish: this.finish.bind(this), recordSpan: this.recordSpan.bind(this) },');
    expect(src).toContain('this.executeToolRound({');
  });
});
