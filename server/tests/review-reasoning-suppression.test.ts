/**
 * 判据 · ReviewService 推理抑制 + 超时可配（R139-C1 · 轮 139 自己 RSI 进化自己）。
 *
 * 靶区：server/src/services/agent/review.service.ts（SYSTEM_PROMPT / user 消息 / 超时归因）+ runtime.ts（超时注入）。
 * 现场（2027-01-01，真实 magpie group/group，同一组 facts）：
 *   无干预 @400  → 0/4（content 空）；@2000 → 0/4（R138 现状，23-27s）；@4000 → 4/6（16-46s，2 次仍截断）
 *   /nothink 单独 @400 → 0/2；system 禁推理单独 @400 → 0/2
 *   组合 @400 → 3/6（156-400 token，3-6s）；组合 @2000 → 6/6（245-1198 token，4-15.5s）
 *   8080 新钩子实况：R138 后 2000 预算下 4/4 变成「15s 内没有响应（超时）」——runtime.ts:245 硬编码 15s 容不下推理延迟；
 *   超时文案指向 UPSTREAM_TIMEOUT_MS（主循环变量），对复核钩子无效——提示指错地方。
 *
 * 本文件钉住（底线不变：截断/超时/垃圾 → unexec 不猜测）：
 *  1. system prompt 含「不要进行任何推理或分析过程」；user 消息以 /nothink 结尾；facts 仍完整在 user 里；
 *  2. REVIEW_PROMPT_VERSION 升到 review-r7-v1（prompt 变了版本必须跟着走）；
 *  3. 既有「只喂事实」不变式不被 /nothink 破坏（messages 长度 2、不含 reasoning/plan/assistant/messages 字样）；
 *  4. 超时错误（AppError UPSTREAM_TIMEOUT）的 reason 指向 REVIEW_TIMEOUT_MS，不再指向 UPSTREAM_TIMEOUT_MS；
 *  5. 非超时错误 reason 不变（不误标）。
 *
 * attribution=human（tests/ 属人目录；本轮 CodeLens 实例按判据先行补红判据）
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/review-reasoning-suppression.test.ts
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { ReviewService, REVIEW_PROMPT_VERSION } from '../src/services/agent/review.service.js';
import { AppError, ErrorCode } from '../src/utils/errors.js';
import type { OpenAICompatibleAdapter } from '../src/providers/openai-compatible.adapter.js';
import type { ReviewFacts } from '../src/types/tool.js';

let db: Db;

const FACTS: ReviewFacts = {
  toolName: 'fs.write',
  callId: 'call_r139',
  iteration: 3,
  cwd: '.',
  affectedPaths: [{ path: 'server/src/services/agent/review.service.ts', operation: 'write', beforeExists: true, beforeBytes: 7467, afterExists: true, afterBytes: 7900 }],
  itemCount: 1,
  sideEffects: ['写入 1 个文件'],
  diffSummary: '+ x',
};
const CTX = { runId: 'run_r', sessionId: 'se_r', provider: 'custom', model: 'group/group', apiKey: 'k', baseUrl: 'http://x.test' };

function fakeAdapter(content: string, finishReason = 'stop') {
  const calls: Array<{ system: string; user: string }> = [];
  const adapter = {
    async chat(req: { messages: Array<{ role: string; content: string }> }) {
      calls.push({ system: String(req.messages[0]?.content), user: String(req.messages[1]?.content) });
      return { content, usage: { promptTokens: 100, completionTokens: 50 }, finishReason };
    },
  } as unknown as OpenAICompatibleAdapter;
  return { adapter, calls };
}
function throwingAdapter(err: Error) {
  return { adapter: { async chat() { throw err; } } as unknown as OpenAICompatibleAdapter };
}

beforeEach(() => { db = createDb(':memory:'); db.exec(SCHEMA_SQL); });
afterEach(() => { db.close(); });

describe('ReviewService · 推理抑制 + 超时可配（R139-C1）', () => {
  it('system prompt 明确禁止推理过程；user 消息以 /nothink 结尾', async () => {
    const { adapter, calls } = fakeAdapter('{"status":"confirmed","findings":[]}');
    await new ReviewService(db, { adapter }).review(FACTS, CTX, 'sync');
    expect(calls[0]?.system).toContain('不要进行任何推理或分析过程');
    expect(calls[0]?.user.trimEnd().endsWith('/nothink')).toBe(true);
  });

  it('/nothink 不破坏「只喂事实」不变式：facts 完整、messages 仍 2 条、不含推理/计划字段', async () => {
    const { adapter, calls } = fakeAdapter('{"status":"confirmed","findings":[]}');
    await new ReviewService(db, { adapter }).review(FACTS, CTX, 'sync');
    const user = calls[0]?.user ?? '';
    expect(user).toContain('server/src/services/agent/review.service.ts');
    expect(user).toContain('"itemCount": 1');
    expect(user).not.toContain('reasoning');
    expect(user).not.toContain('plan');
    expect(user).not.toContain('assistant');
  });

  it('REVIEW_PROMPT_VERSION 随 prompt 变更升版为 review-r7-v1', () => {
    expect(REVIEW_PROMPT_VERSION).toBe('review-r7-v1');
  });

  it('超时错误（UPSTREAM_TIMEOUT）的 reason 指向 REVIEW_TIMEOUT_MS，不再误指 UPSTREAM_TIMEOUT_MS', async () => {
    const svc = new ReviewService(db, throwingAdapter(new AppError(ErrorCode.UPSTREAM_TIMEOUT, '上游（x）在 15s 内没有响应（超时）')));
    const r = await svc.review(FACTS, CTX, 'sync');
    expect(r.status).toBe('unexec');
    expect(r.reason).toContain('REVIEW_TIMEOUT_MS');
    expect(r.reason).not.toContain('UPSTREAM_TIMEOUT_MS');
  });

  it('非超时错误 reason 不变（不误标为超时）', async () => {
    const svc = new ReviewService(db, throwingAdapter(new AppError(ErrorCode.UPSTREAM_ERROR, '上游 500')));
    const r = await svc.review(FACTS, CTX, 'sync');
    expect(r.status).toBe('unexec');
    expect(r.reason).toContain('复核调用失败');
    expect(r.reason).not.toContain('REVIEW_TIMEOUT_MS');
  });
});
