/**
 * 判据 · 80% 硬限瘦身的工具 schema 计量（R36-C1 · 修复 · 轮 36 裸奔 B1）。
 *
 * 诊断（轮 36 · 双循环互审 → 实测）：
 *  - `ContextManager.buildViewLocked` 的 75% 压缩触发与 occupancy 都把 provider tool schema 计入
 *    `estimateMessagesTokens(messages, tools)`；但 80% 硬限瘦身调 `applyContextBudget(messages, hardLimit)`
 *    时**不透传 tools**，且 `applyContextBudget` 内部两次 `estimateMessagesTokens(messages)` 也没有
 *    带 tools 的口子（函数签名只有 keepTail / truncateAt）。
 *  - 后果：native 调用每轮携带的 tools schema（常见数千 token）在瘦身后被从估算里抹掉 →
 *    `overBudget`（`estimated > hardLimit`）恒假、`occupancy` / `context_notice.estimatedTokensAfter`
 *    偏低 → 超窗请求照常发往上游（400），「硬限中止」形同虚设。
 *  - 另：`applyContextBudget` 此前 0 判据（裸奔）。
 *
 * 本文件钉住：
 *  1. 不传 tools 时与旧口径逐字一致（向后兼容）；
 *  2. 传 tools → `estimatedTokens` 与 `estimateMessagesTokens(messages, tools)` 同口径（含 schema）；
 *  3. 超大 tools：「丢弃消息也救不回」→ estimatedTokens 如实 > limit（旧实现报 ≤ limit 的假绿）；
 *  4. `ContextManager.buildView` 在 tools 撑爆硬限时 `overBudget === true`；tools 正常时不误判；
 *  5. 硬限瘦身后的 `estimatedTokens` / `occupancy` 仍含 tools（观测口径一致）。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/context-budget-tools.test.ts
 */
import { describe, expect, it, vi } from 'vitest';
import {
  applyContextBudget,
  estimateMessagesTokens,
  CONTEXT_HARD_LIMIT,
} from '../src/services/agent/token-estimator.js';
import { ContextManager } from '../src/services/agent/context-manager.service.js';
import type { MessageRow } from '../src/services/memory/message.repository.js';

function row(seq: number, role: MessageRow['role'], content: string): MessageRow {
  return {
    id: `m${seq}`,
    session_id: 's1',
    seq,
    role,
    content,
    segments_json: null,
    reasoning_content: null,
    tool_calls_json: null,
    tool_call_id: null,
    finish_reason: null,
    usage_json: null,
    tokens: 0,
    is_summary: 0,
    created_at: seq,
  };
}

/** native 形态的 provider tool schema（每轮随请求发送），description 撑大到指定字符数。 */
function bigTools(descriptionChars: number): unknown {
  return [
    {
      type: 'function',
      function: {
        name: 'fs_read',
        description: 'x'.repeat(descriptionChars),
        parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
      },
    },
  ];
}

describe('R36-C1 · applyContextBudget 计入 provider tool schema（纯口径）', () => {
  it('不传 tools 时与旧口径逐字一致（向后兼容）', () => {
    const messages = [
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'hi' },
    ];
    const r = applyContextBudget(messages, 10_000);
    expect(r.estimatedTokens).toBe(estimateMessagesTokens(messages));
    expect(r.droppedToolGroups).toBe(0);
    expect(r.truncatedOutputs).toBe(0);
  });

  it('传 tools → estimatedTokens 与 estimateMessagesTokens(messages, tools) 同口径（含 schema）', () => {
    const messages = [{ role: 'user', content: 'hi' }];
    const tools = bigTools(4000);
    const withTools = applyContextBudget(messages, 10_000, { tools });
    expect(withTools.estimatedTokens).toBe(estimateMessagesTokens(messages, tools));
    expect(withTools.estimatedTokens).toBeGreaterThan(estimateMessagesTokens(messages));
    // 无 tools 口径不受影响
    expect(applyContextBudget(messages, 10_000).estimatedTokens).toBe(estimateMessagesTokens(messages));
  });

  it('超大 tools：丢弃消息也救不回 → 如实 > limit（旧实现报 ≤ limit 的假绿）', () => {
    const pair = (i: number) => [
      {
        role: 'assistant',
        content: '',
        tool_calls: [{ id: `c${i}`, type: 'function', function: { name: 'fs_read', arguments: '{"path":"a"}' } }],
      },
      { role: 'tool', content: 'y'.repeat(300), tool_call_id: `c${i}` },
    ];
    const messages = [
      { role: 'system', content: 'sys' },
      ...[1, 2, 3, 4, 5, 6].flatMap((i) => pair(i)),
      { role: 'user', content: 'next' },
    ];
    const tools = bigTools(8000); // 单 tools 就 ~2000 token，limit 500 救不回
    const r = applyContextBudget(messages, 500, { tools });
    expect(r.estimatedTokens).toBeGreaterThan(500);
    // 该丢的旧工具往返仍然会丢（瘦身动作本身没坏）
    expect(r.droppedToolGroups).toBeGreaterThan(0);
  });
});

describe('R36-C1 · ContextManager.buildView 硬限判定含 tools（行为）', () => {
  function makeDeps(rows: MessageRow[], contextWindow: number) {
    const notices: Array<Record<string, unknown>> = [];
    const deps = {
      messages: { listBySession: vi.fn(() => rows), insertAt: vi.fn() },
      resolveContextWindow: vi.fn(() => contextWindow),
      sse: { emit: vi.fn((name: string, data: Record<string, unknown>) => { if (name === 'context_notice') notices.push(data); }) },
      summarize: vi.fn(async () => '没有九段式小标题的一段话。'),
    };
    return { deps, notices };
  }

  it('tools 撑爆 80% 硬限 → overBudget 为真（旧实现抹掉 tools → 假绿）', async () => {
    const { deps } = makeDeps([row(1, 'user', 'hi')], 1000); // hardLimit = 800
    const cm = new ContextManager(deps as never);
    const view = await cm.buildView('s1', 'p', 'm', 'sys', bigTools(4000)); // tools ~1000 token
    expect(view.overBudget).toBe(true);
    expect(view.estimatedTokens).toBeGreaterThan(Math.floor(1000 * CONTEXT_HARD_LIMIT));
    expect(view.occupancy).toBeGreaterThan(CONTEXT_HARD_LIMIT);
  });

  it('tools 很小 → 不误判 overBudget；estimatedTokens 仍含 tools', async () => {
    const { deps } = makeDeps([row(1, 'user', 'hi')], 1000);
    const cm = new ContextManager(deps as never);
    const tools = bigTools(20);
    const view = await cm.buildView('s1', 'p', 'm', 'sys', tools);
    expect(view.overBudget).toBe(false);
    expect(view.estimatedTokens).toBeGreaterThan(estimateMessagesTokens([{ role: 'system', content: 'sys' }, { role: 'user', content: 'hi' }]));
  });

  it('硬限瘦身后的 estimatedTokens / occupancy 不丢 tools（观测口径一致）', async () => {
    const { deps, notices } = makeDeps([row(1, 'user', 'hi')], 1000);
    const cm = new ContextManager(deps as never);
    const view = await cm.buildView('s1', 'p', 'm', 'sys', bigTools(4000));
    // 瘦身分支发过 context_notice，其 estimatedTokensAfter 与返回的 estimatedTokens 同口径（含 tools）
    expect(notices.length).toBeGreaterThan(0);
    expect(notices[notices.length - 1]!.estimatedTokensAfter).toBe(view.estimatedTokens);
    expect(view.estimatedTokens).toBeGreaterThan(800);
  });
});
