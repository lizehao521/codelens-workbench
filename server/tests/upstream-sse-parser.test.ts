/**
 * R60 · upstream-sse-parser 单元判据（parseUpstreamSSE 拆出的解析步）。
 *
 * 目的：把「114 行单函数拆出」的解析语义钉在可独立断言的导出面上，而不是只靠
 * `parseUpstreamSSE` 端到端间接覆盖：
 *   · 非法 JSON / 非对象 payload / 空 choices 一律返回 [] 且不抛（解析失败不升级为异常）；
 *   · usage 口径：有限非负（脏数字当「没给」，保留已累计值）；
 *   · extractContent 支持 string / content 数组 / 嵌套 content 对象；
 *   · tool_call 分片只保留带 id 或 function 的项。
 * 运行方式：`cd server && npx vitest run tests/upstream-sse-parser.test.ts`
 * 预期结果：全绿（红→绿：拆出前这些导出面不存在；端到端行为由 upstream-sse-shapes/usage 双保险）。
 */
import { describe, expect, it } from 'vitest';
import {
  createSseParseState,
  extractContent,
  extractToolCallDeltas,
  handleSseData,
  parseSseLine,
  readUsageInto,
} from '../src/providers/upstream-sse-parser.js';

describe('upstream-sse-parser（R60 拆分判据）', () => {
  it('parseSseLine：只认 data: 行并剥离前缀与首尾空白', () => {
    expect(parseSseLine('  data: {"a":1}  ')).toBe('{"a":1}');
    expect(parseSseLine('data:[DONE]')).toBe('[DONE]');
    expect(parseSseLine('event: ping')).toBeNull();
    expect(parseSseLine('   ')).toBeNull();
  });

  it('handleSseData：非法 JSON / 非对象 payload 返回空数组而不是抛错', () => {
    const state = createSseParseState();
    expect(handleSseData(state, 'not-json')).toEqual([]);
    expect(handleSseData(state, '[]')).toEqual([]);
    expect(state.usage).toEqual({ promptTokens: 0, completionTokens: 0 });
  });

  it('handleSseData：usage 有限非负口径（脏数字不覆盖已累计值）', () => {
    const state = createSseParseState();
    handleSseData(state, JSON.stringify({ choices: [], usage: { prompt_tokens: 12, completion_tokens: 3 } }));
    handleSseData(state, JSON.stringify({ choices: [], usage: { prompt_tokens: 'NaN?', completion_tokens: -5 } }));
    expect(state.usage).toEqual({ promptTokens: 12, completionTokens: 3 });
  });

  it('handleSseData：message 形状产出 delta 并记录 finish_reason', () => {
    const state = createSseParseState();
    const events = handleSseData(
      state,
      JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: 'hi' }, finish_reason: 'stop' }] }),
    );
    expect(events).toEqual([{ type: 'delta', text: 'hi' }]);
    expect(state.finishReason).toBe('stop');
  });

  it('extractContent：string / content 数组 / 嵌套 content 对象', () => {
    expect(extractContent('plain')).toBe('plain');
    expect(extractContent([{ text: 'a' }, { content: [{ text: 'b' }] }, 'x'])).toBe('ab');
    expect(extractContent({ content: [{ text: 'c' }] })).toBe('c');
    expect(extractContent(null)).toBe('');
  });

  it('extractToolCallDeltas：丢弃既无 function 又无 id 的项', () => {
    const deltas = extractToolCallDeltas({
      tool_calls: [{ index: 0, id: 'c1', function: { name: 'f' } }, { index: 1 }, null, 'x'],
    });
    expect(deltas).toHaveLength(1);
    expect(deltas[0]?.id).toBe('c1');
  });

  it('readUsageInto：非对象 source 不改 state', () => {
    const state = createSseParseState();
    readUsageInto(state, null);
    readUsageInto(state, 'nope');
    expect(state.usage).toEqual({ promptTokens: 0, completionTokens: 0 });
  });
});
