/** 判据（C1·Act）：executor 从 run 级 provider 读实时占用/取消信号，写前关闸。 */
import { describe, expect, it } from 'vitest';
import { ToolExecutor, type ExecutorDeps } from '../tools/executor.service.js';
import { fsWriteTool } from '../../tools/builtin/fs-write.tool.js';
import { WRITE_GATE_OCCUPANCY } from './write-guard.js';

describe('实际工具装配：写闸接线', () => {
  it('从 executor 的 run-scoped provider 读取实时占用率并在写盘之前拒绝', async () => {
    let occupancy = WRITE_GATE_OCCUPANCY;
    let cancelled: string | null = null;
    let invoked = 0;
    const definition = {
      ...fsWriteTool,
      handler: async (_args: Record<string, unknown>, ctx: Parameters<typeof fsWriteTool.handler>[1]) => {
        invoked += 1;
        return fsWriteTool.handler({ path: 'should-not-exist.txt', operation: 'create', content: 'no' }, ctx);
      },
    };
    const deps = {
      toolCalls: { markRunning: () => undefined, markFinished: () => undefined },
      toolResults: { insert: () => ({ id: 'unused' }) },
      approvals: { hasSessionGrant: () => false },
      sse: { emit: () => undefined },
      sandboxRoot: 'unused', allowedDirs: [], contextOccupancy: () => occupancy,
      finishReason: () => cancelled,
      canRetry: () => false, onRetryConsumed: () => undefined,
    } as unknown as ExecutorDeps;
    const executor = new ToolExecutor(deps);
    const toolCall = {
      id: 'write-gate-wire', session_id: 's1', call_id: 'c1', tool_name: 'fs.write', status: 'pending',
    } as Parameters<typeof executor.executeBatch>[0][number]['toolCall'];
    const item = { toolCall, definition, args: { path: 'should-not-exist.txt', operation: 'create', content: 'no' },
      digest: 'digest', verdict: { risk: 'medium' as const, approvalMode: 'soft' as const },
      channel: 'native' as const, iteration: 1 };
    const outcomes = await executor.executeBatch([item]);
    const outcome = outcomes.get('c1');
    expect(invoked).toBe(1);
    expect(outcome?.status).toBe('failed');
    expect(outcome?.summary).toContain('NOT_RUN');
    expect(occupancy).toBe(WRITE_GATE_OCCUPANCY);
    occupancy = 0.1;
    cancelled = 'aborted';
    const cancelledOutcome = (await executor.executeBatch([{ ...item, toolCall: { ...toolCall, call_id: 'c2', id: 'write-gate-cancelled' } }])).get('c2');
    expect(cancelledOutcome?.status).toBe('failed');
    expect(cancelledOutcome?.summary).toContain('aborted');
    expect(invoked).toBe(2);
  });
});
