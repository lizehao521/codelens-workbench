/**
 * 轮 47 · R47-C1 判据：`latestPromptUsage` 校准地板的数值口径 —— 只认**有限正数**。
 *
 * P2-5 的校准地板（token-estimator.ts）取「最新一条上游账单 promptTokens」给压缩判定托底。
 * 旧守卫只写 `typeof === 'number' && > 0`：JSON 里的 `1e999`（JSON.parse → Infinity）
 * 照样通过 → `estimated = Math.max(estimated, Infinity)` = Infinity →
 * `occupancyRatio` 恒被夹到 2（> 0.75）→ 每轮都进压缩分支（一次 LLM 摘要调用 + 落锚点），
 * 且 `estimatedTokensBefore: Infinity` 进 SSE（JSON 序列化后成 null）。
 *
 * 与 R46-C2 的 usage_json 读侧同口径：非法数值一律当「没给」——继续向前找上一条
 * 真实账单；都没有则回 0（既有行为）。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/prompt-usage-calibration-finite.test.ts
 */
import { describe, expect, it, vi } from 'vitest';
import { latestPromptUsage } from '../src/services/agent/token-estimator.js';
import { ContextManager } from '../src/services/agent/context-manager.service.js';
import type { MessageRow } from '../src/services/memory/message.repository.js';

const usageRow = (raw: string) => ({ usage_json: raw });

describe('R47-C1 · latestPromptUsage 只认有限正数（1e999 → Infinity 不得当地板）', () => {
  it('1e999（JSON 解析成 Infinity）被跳过：没有别的账单 → 0', () => {
    expect(latestPromptUsage([usageRow('{"promptTokens":1e999}')])).toBe(0);
  });

  it('最新行是 Infinity → 继续向前找上一条真实账单', () => {
    const rows = [usageRow('{"promptTokens":5000}'), usageRow('{"promptTokens":1e999}')];
    expect(latestPromptUsage(rows)).toBe(5000);
  });

  it('负值 / 非数字照旧被忽略（旧口径零漂移）', () => {
    expect(latestPromptUsage([usageRow('{"promptTokens":-5}'), usageRow('{"promptTokens":0}')])).toBe(0);
    expect(latestPromptUsage([usageRow('{"promptTokens":"5000"}')])).toBe(0);
  });

  it('正常账单照旧取最新（零漂移）', () => {
    expect(
      latestPromptUsage([usageRow('{"promptTokens":5000}'), usageRow('{"promptTokens":7000}')]),
    ).toBe(7000);
  });
});

describe('R47-C1 · e2e：带毒 usage 行不得把 buildView 推进压缩分支', () => {
  function row(seq: number, role: MessageRow['role'], content: string, extra: Partial<MessageRow> = {}): MessageRow {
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
      ...extra,
    };
  }

  it('大窗口 + 最新行 usage_json=1e999 → occupancy 有限且 < 0.75，不调 summarize、不压缩', async () => {
    const rows: MessageRow[] = [];
    for (let i = 1; i <= 30; i += 1) {
      rows.push(row(i, i % 2 === 1 ? 'user' : 'assistant', `这是第 ${i} 条较长的会话内容，用于撑起普通会话的体量。`));
    }
    // 最新一条 assistant 的上游账单被写坏（DB 外部篡改 / 旧版本残留 / 上游脏数据）：
    // 1e999 在 JSON.parse 之后是 Infinity。
    rows[29] = { ...rows[29]!, usage_json: '{"promptTokens":1e999,"completionTokens":10}' };

    const summarize = vi.fn(async () => '不应被调用');
    const cm = new ContextManager({
      messages: { listBySession: vi.fn(() => rows), insertAt: vi.fn() } as never,
      resolveContextWindow: vi.fn(() => 200_000), // 大窗口：正常会话永远到不了 75%
      sse: { emit: vi.fn() } as never,
      summarize,
    });
    const view = await cm.buildView('s1', 'p', 'm', 'sys');

    expect(Number.isFinite(view.estimatedTokens)).toBe(true);
    expect(Number.isFinite(view.occupancy)).toBe(true);
    expect(view.occupancy).toBeLessThan(0.75);
    expect(view.compacted).toBe(false);
    expect(view.contextPressure).toBe(false);
    expect(summarize).not.toHaveBeenCalled();
  });
});
