/**
 * 判据 · 压缩摘要计入 sessions 计数（R35-C4 · 修复 · 轮 35 诊断新发现）。
 *
 * 诊断（轮 35 · 双循环互审 → 实测）：
 *  - `context-manager.service.ts` 压缩成功后 `messages.insertAt({ isSummary: true, tokens })`
 *    落了一条 messages 行（session 列表可见 isSummary），但**不调 `sessions.bumpCounters`**
 *    → `sessions.message_count` / `total_tokens` 少记 1 条 / 摘要的 token 估算值
 *    （R32-C2 / R33-C2 已补 continuation / resume 四处，压缩摘要这一处漏网）。
 *  - 受影响面：`sessions.controller` 的 messageCount、`session.repository.maybeUpdateSummary`
 *    的自动摘要水位阈值（message_count）。
 *
 * 本文件钉住：
 *  1. 压缩成功 → `bumpCounters(1, summaryTokens)`，与 insertAt 写入的 tokens 同口径；
 *  2. 保真失败 / 未压缩 → 不调用；缺省不注入 → 旧调用方零影响（不抛）；
 *  3. `buildContextManager` 透传 bumpCounters（装配接线真通）；
 *  4. 静态护栏：`run-assembly` 把 `deps.sessions.bumpCounters(sessionId, …)` 接进 buildContextManager。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/token-accounting-compaction-summary.test.ts
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ContextManager } from '../src/services/agent/context-manager.service.js';
import { buildContextManager } from '../src/services/agent/run-services.js';
import { estimateTextTokens } from '../src/services/agent/token-estimator.js';
import type { MessageRow } from '../src/services/memory/message.repository.js';

function row(seq: number, role: MessageRow['role'], content: string): MessageRow {
  return {
    id: `m${seq}`, session_id: 's1', seq, role, content, segments_json: null,
    reasoning_content: null, tool_calls_json: null, tool_call_id: null, finish_reason: null,
    usage_json: null, tokens: 0, is_summary: 0, created_at: seq,
  };
}

function manyRows(n: number): MessageRow[] {
  const out: MessageRow[] = [];
  for (let i = 1; i <= n; i += 1) {
    out.push(row(i, i % 2 === 1 ? 'user' : 'assistant', `这是第 ${i} 条较长的会话内容，用于撑满上下文窗口以触发压缩逻辑。`));
  }
  return out;
}

const NINE_SECTION_SUMMARY = [
  '任务目标：完成演示', '关键决策：采用压缩方案', '已执行工具及结果：无',
  '用户偏好与约束：中文', '未解决问题：无', '重要文件路径：无',
  '错误与恢复：无', '当前状态：进行中', '下一步计划：继续',
].join('\n');

describe('R35-C4 · 压缩摘要计入 sessions 计数', () => {
  it('压缩成功：bumpCounters(1, summaryTokens) 与 insertAt 写入的 tokens 同口径', async () => {
    const insertAt = vi.fn((input: { tokens?: number }) => input);
    const bumpCounters = vi.fn();
    const deps: Record<string, unknown> = {
      messages: { listBySession: vi.fn(() => manyRows(30)), insertAt },
      resolveContextWindow: vi.fn(() => 30),
      sse: { emit: vi.fn() },
      summarize: vi.fn(async () => NINE_SECTION_SUMMARY),
      bumpCounters,
    };
    const view = await new ContextManager(deps as never).buildView('s1', 'p', 'm', 'sys');
    expect(view.compacted).toBe(true);
    expect(insertAt).toHaveBeenCalledTimes(1);
    const written = insertAt.mock.calls[0]![0] as { tokens?: number; isSummary?: boolean };
    expect(written.isSummary).toBe(true);
    expect(written.tokens).toBe(estimateTextTokens(NINE_SECTION_SUMMARY));
    expect(bumpCounters).toHaveBeenCalledTimes(1);
    expect(bumpCounters).toHaveBeenCalledWith(1, written.tokens);
  });

  it('保真失败 → 不调用 bumpCounters；缺省不注入（旧调用方）→ 不抛', async () => {
    const bumpCounters = vi.fn();
    const deps: Record<string, unknown> = {
      messages: { listBySession: vi.fn(() => manyRows(30)), insertAt: vi.fn() },
      resolveContextWindow: vi.fn(() => 30),
      sse: { emit: vi.fn() },
      summarize: vi.fn(async () => '只是一段没有九段式小标题的垃圾摘要。'),
      bumpCounters,
    };
    const view = await new ContextManager(deps as never).buildView('s1', 'p', 'm', 'sys');
    expect(view.compacted).toBe(false);
    expect(bumpCounters).not.toHaveBeenCalled();

    const noHook: Record<string, unknown> = {
      messages: { listBySession: vi.fn(() => [row(1, 'user', 'hi')]), insertAt: vi.fn() },
      resolveContextWindow: vi.fn(() => 200_000),
      sse: { emit: vi.fn() },
      summarize: vi.fn(async () => NINE_SECTION_SUMMARY),
    };
    await expect(new ContextManager(noHook as never).buildView('s1', 'p', 'm', 'sys')).resolves.toBeTruthy();
  });

  it('buildContextManager 透传 bumpCounters（接线真通：压缩成功 → 回调触发）', async () => {
    const bumpCounters = vi.fn();
    const cm = buildContextManager({
      messages: { listBySession: () => manyRows(30), insertAt: () => ({}) } as never,
      channelRouter: { resolveCapabilities: () => ({ contextWindow: 30 }) } as never,
      adapter: { chat: async () => ({ content: NINE_SECTION_SUMMARY }) } as never,
      baseUrl: 'http://127.0.0.1:1', apiKey: 'k', model: 'm',
      sse: { emit: () => undefined } as never,
      turnSignal: new AbortController().signal,
      bumpCounters,
    });
    const view = await cm.buildView('s1', 'p', 'm', 'sys');
    expect(view.compacted).toBe(true);
    expect(bumpCounters).toHaveBeenCalledTimes(1);
    expect(bumpCounters).toHaveBeenCalledWith(1, estimateTextTokens(NINE_SECTION_SUMMARY));
  });

  it('静态护栏：run-assembly 把 deps.sessions.bumpCounters 接进 buildContextManager', () => {
    const src = readFileSync(path.resolve(process.cwd(), 'src/services/agent/run-assembly.ts'), 'utf8');
    expect(src).toContain('deps.sessions.bumpCounters(p.sessionId');
  });
});
