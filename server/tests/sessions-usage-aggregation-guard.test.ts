/**
 * 轮 46 · R46-C2 判据：`messages.usageBySession` 的数值边界 —— token 账不得被非法数值污染。
 *
 * 既有口径（message.repository.ts:237）声明「损坏 JSON 按 0 计」，但只做了
 * `typeof parsed.X === 'number'`：`-5`（合法 JSON）与 `1e999`（JSON 合法 → JS 的
 * Infinity）都会被当真值累加 → `GET /api/v1/sessions/:id/usage` 返回负 token 账，
 * 或合计变 Infinity（`JSON.stringify` 之后是 **null**）。与「损坏 JSON 按 0 计」同口径：
 * 只接受有限非负数。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/sessions-usage-aggregation-guard.test.ts
 */
import { describe, expect, it } from 'vitest';
import { createDb } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { MessageRepository } from '../src/services/memory/message.repository.js';
import { SessionRepository } from '../src/services/memory/session.repository.js';

/** messages.session_id 有外键 → 先建一条会话行（本判据只关心 usage 聚合，不关心认领流程）。 */
function repo(): { messages: MessageRepository; sessionId: string } {
  const db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  const sessionId = new SessionRepository(db).create({ provider: 'openai', model: 'gpt-4o-mini' }).id;
  return { messages: new MessageRepository(db), sessionId };
}

describe('R46-C2 · usage_json 聚合数值边界（有限非负）', () => {
  it('负数按 0 计（合法 JSON 的非法数值不得把 token 账拉成负）', () => {
    const { messages, sessionId } = repo();
    messages.insert({
      sessionId, role: 'assistant', content: 'a',
      usageJson: '{"promptTokens":-5,"completionTokens":-3}',
    });
    const u = messages.usageBySession(sessionId);
    expect(u.promptTokens).toBe(0);
    expect(u.completionTokens).toBe(0);
    expect(u.byMessage[0]?.promptTokens).toBe(0);
    expect(u.byMessage[0]?.completionTokens).toBe(0);
  });

  it('1e999（JSON 解析成 Infinity）按 0 计 —— 否则合计变 Infinity、序列化后成 null', () => {
    const { messages, sessionId } = repo();
    messages.insert({
      sessionId, role: 'assistant', content: 'a',
      usageJson: '{"promptTokens":1e999,"completionTokens":10}',
    });
    const u = messages.usageBySession(sessionId);
    expect(u.promptTokens).toBe(0);
    expect(u.completionTokens).toBe(10);
    const total = u.promptTokens + u.completionTokens;
    expect(Number.isFinite(total)).toBe(true);
    expect(JSON.parse(JSON.stringify({ total })).total).toBe(10);
  });

  it('正常行照旧累加（零漂移：正整数求和；损坏 JSON 仍按 0）', () => {
    const { messages, sessionId } = repo();
    messages.insert({ sessionId, role: 'assistant', content: 'a', usageJson: JSON.stringify({ promptTokens: 100, completionTokens: 50 }) });
    messages.insert({ sessionId, role: 'assistant', content: 'b', usageJson: 'not-json{' });
    messages.insert({ sessionId, role: 'assistant', content: 'c', usageJson: JSON.stringify({ promptTokens: 30, completionTokens: 20 }) });
    const u = messages.usageBySession(sessionId);
    expect(u.promptTokens).toBe(130);
    expect(u.completionTokens).toBe(70);
    expect(u.byMessage).toHaveLength(3);
    expect(u.byMessage[1]?.promptTokens).toBe(0);
  });
});
