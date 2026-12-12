// BUG-5 回归：重复的 tool_call 事件不得把工具从终态（success/failed…）打回 running/pending。
// 架构上 tool_call 有 5 处发射点，重复到达时 upsertToolCall 必须幂等。
import { beforeEach, describe, expect, it } from 'vitest';
import type { AgentToolCallPayload, AgentToolResultPayload } from '../src/types';
import { useToolCallStore } from '../src/stores/toolCallStore';

function callPayload(patch: Partial<AgentToolCallPayload> = {}): AgentToolCallPayload {
  return {
    callId: 'call_1',
    name: 'fs.read',
    category: 'file',
    source: 'builtin',
    risk: 'low',
    approvalMode: 'none',
    arguments: { path: 'data/a.txt' },
    iteration: 1,
    status: 'pending',
    ...patch,
  };
}

beforeEach(() => {
  useToolCallStore.getState().reset();
});

describe('upsertToolCall 状态幂等（BUG-5）', () => {
  it('success 后同 callId 再 upsert：status 保持 success，summary/retryCount 保留', () => {
    const store = useToolCallStore;
    store.getState().upsertToolCall(callPayload(), 'msg_1', 1_000);
    // 制造一次重试并回填成功结果（retryCount=1、summary 被写入）
    store.getState().markRetry('call_1');
    const result: AgentToolResultPayload = {
      callId: 'call_1',
      name: 'fs.read',
      status: 'success',
      summary: '读取成功：12 行',
      data: { content: [{ text: 'ok' }] },
    };
    store.getState().applyResult(result, 2_000);

    expect(store.getState().byId.call_1?.status).toBe('success');
    expect(store.getState().byId.call_1?.summary).toBe('读取成功：12 行');
    expect(store.getState().byId.call_1?.retryCount).toBe(1);

    // 重复的 tool_call 事件（同一 callId，审批模式仍为 none）
    store.getState().upsertToolCall(callPayload(), 'msg_1', 3_000);

    const after = store.getState().byId.call_1;
    expect(after?.status).toBe('success');
    expect(after?.summary).toBe('读取成功：12 行');
    expect(after?.retryCount).toBe(1);
    expect(after?.startedAt).toBe(1_000);
    // 重复事件不应重复挂靠消息
    expect(store.getState().byMessage.msg_1).toEqual(['call_1']);
  });

  it('failed 终态同样不被重复 tool_call 打回', () => {
    const store = useToolCallStore;
    store.getState().upsertToolCall(callPayload(), 'msg_1', 10);
    store.getState().applyResult(
      { callId: 'call_1', name: 'fs.read', status: 'failed', summary: '读失败', error: { code: 'TOOL_FAILED', message: 'boom' } },
      20,
    );
    store.getState().upsertToolCall(callPayload(), 'msg_1', 30);
    expect(store.getState().byId.call_1?.status).toBe('failed');
    // 既有合并逻辑保留 summary，但不保留 error（不在本次修复范围）
    expect(store.getState().byId.call_1?.summary).toBe('读失败');
  });

  it('新 callId 仍按审批模式设初态：none→running，soft→pending', () => {
    const store = useToolCallStore;
    store.getState().upsertToolCall(callPayload({ callId: 'call_none', approvalMode: 'none' }), 'msg_1', 100);
    store.getState().upsertToolCall(callPayload({ callId: 'call_soft', approvalMode: 'soft' }), 'msg_1', 200);

    expect(store.getState().byId.call_none?.status).toBe('running');
    expect(store.getState().byId.call_soft?.status).toBe('pending');
    expect(store.getState().byId.call_soft?.startedAt).toBe(200);
  });
});
