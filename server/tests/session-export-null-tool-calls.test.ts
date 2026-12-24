/**
 * 判据 · 会话导出：tool_calls_json 含脏元素时不得 500（R29-C1）。
 *
 * 背景：`renderMessage` 里为了拿 call_id，曾把 `tool_calls_json` 再 parse 一遍并按
 * `calls.indexOf(call)` 去原始数组取 `id`。但 `calls` 是 `parseToolCallsJson` **过滤后**
 * 的数组（null / 非对象已被剔除），下标与原始数组不再对齐：
 *   - 原始数组前面出现 `null` 时：`typeof null === 'object'` 为真 → 读取 `null.id`
 *     → TypeError → 整个导出端点 500（违背「一个坏字段不得 500 整个导出」的承诺）；
 *   - 原始数组前面是数字/字符串时：call_id 丢成空串（信息失真）。
 * 修复后直接使用 `parseToolCallsJson` 已产出的 `call.id`（同一份解析结果），两处问题同时消失。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/session-export-null-tool-calls.test.ts
 */
import { describe, expect, it } from 'vitest';
import type { MessageRow } from '../src/services/memory/message.repository.js';
import type { SessionRow } from '../src/services/memory/session.repository.js';
import { renderSessionMarkdown } from '../src/services/export/markdown-export.service.js';

const session = {
  id: '00000000-0000-4000-8000-000000000001',
  title: '导出判据',
  provider: 'p',
  model: 'm',
  created_at: 1_700_000_000_000,
  updated_at: 1_700_000_000_000,
  total_tokens: 0,
} as unknown as SessionRow;

function msgWithCalls(toolCallsJson: string): MessageRow {
  return {
    id: 'm1',
    session_id: session.id,
    seq: 1,
    role: 'assistant',
    content: '我来读文件。',
    reasoning_content: null,
    tool_calls_json: toolCallsJson,
    tool_call_id: null,
    segments_json: null,
    usage_json: null,
    tokens: 0,
    is_summary: 0,
    created_at: 1_700_000_000_001,
  } as unknown as MessageRow;
}

describe('R29-C1 会话导出：tool_calls_json 脏元素容错', () => {
  it('数组含 null 前缀时不得抛错，且仍输出后面的合法调用的 call_id', () => {
    const doc = renderSessionMarkdown({
      session,
      messages: [
        msgWithCalls('[null, {"id":"call_1","function":{"name":"fs_read","arguments":"{}"}}]'),
      ],
      toolCalls: [],
    });
    expect(doc).toContain('- `fs_read` (call_id: `call_1`)');
  });

  it('数组含非对象前缀时 call_id 取过滤后元素自己的 id（不是按原始下标错位取）', () => {
    const doc = renderSessionMarkdown({
      session,
      messages: [
        msgWithCalls('[123,"x", {"id":"call_2","function":{"name":"fs_read","arguments":"{}"}}]'),
      ],
      toolCalls: [],
    });
    expect(doc).toContain('- `fs_read` (call_id: `call_2`)');
  });

  it('正常数组：call_id 照旧输出（回归）', () => {
    const doc = renderSessionMarkdown({
      session,
      messages: [
        msgWithCalls('[{"id":"call_3","function":{"name":"fs_read","arguments":"{}"}}]'),
      ],
      toolCalls: [],
    });
    expect(doc).toContain('- `fs_read` (call_id: `call_3`)');
  });

  it('id 缺失/非字符串：不带 call_id，不抛错', () => {
    const doc = renderSessionMarkdown({
      session,
      messages: [msgWithCalls('[{"id":42,"function":{"name":"fs_read","arguments":"{}"}}]')],
      toolCalls: [],
    });
    expect(doc).toContain('- `fs_read`');
    expect(doc).not.toContain('call_id:');
  });
});
