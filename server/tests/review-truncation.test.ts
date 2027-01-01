/**
 * 判据 · ReviewService 截断识别（R138-C1 · 轮 138 自己 RSI 进化自己）。
 *
 * 靶区：server/src/services/agent/review.service.ts
 * 现场（2027-01-01，agent_reviews 全历史 + 真实 magpie 对照实验）：unexec 654 / 1075 = 61%，
 * unexec 行 completion_tokens 恒 400、reason 恒「复核输出不是可解析的 JSON，按未执行处理」。
 * 对照实验（同 prompt 同 facts）：maxTokens=400 → finish_reason=length、content 空、thinking 吃光预算；
 * maxTokens=2000 → finish_reason=stop、1631 token、content={"status":"confirmed","findings":[]}；
 * thinking:disabled 对该网关无效（2000 也用满、content 空）。
 * 根因：review.service.ts:134 maxTokens 400 硬编码；:147 只取 content、丢弃 finishReason；
 * 截断与「模型输出垃圾」被记成同一种 unexec，无法归因。
 *
 * 本文件钉住（只修截断/解析，**不弱化复核口径**）：
 *  1. 截断（finishReason=length）仍判 unexec——不猜测、不改判为通过；
 *  2. 但 reason 必须能区分「截断」与「非 JSON」：含 finishReason 与 completionTokens，不含「不是可解析的 JSON」；
 *  3. 请求 maxTokens 必须 ≥ 1600（实测 1631 才出完整 JSON；400 是硬证据）；
 *  4. 既有「非 JSON → unexec，不猜测」语义零变化（finishReason=stop + 垃圾输出仍是旧 reason）；
 *  5. 截断的 usage 照常落库（审计面不撒谎）。
 *
 * attribution=human（tests/ 属人目录；本轮 CodeLens 实例按判据先行补红判据，不改任何既有断言）
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/review-truncation.test.ts
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { ReviewService } from '../src/services/agent/review.service.js';
import type { OpenAICompatibleAdapter } from '../src/providers/openai-compatible.adapter.js';
import type { ReviewFacts } from '../src/types/tool.js';

let db: Db;

const FACTS: ReviewFacts = {
  toolName: 'fs.write',
  callId: 'call_trunc',
  iteration: 2,
  cwd: 'C:/ws',
  affectedPaths: [{ path: 'C:/ws/a.ts', operation: 'write', beforeExists: true, beforeBytes: 1, afterExists: true, afterBytes: 2 }],
  itemCount: 1,
  sideEffects: [],
  diffSummary: '+ x',
};

const CTX = { runId: 'run_t', sessionId: 'se_t', provider: 'custom', model: 'group/group', apiKey: 'k', baseUrl: 'http://x.test' };

/** 与 review.service.test.ts 的 fakeAdapter 同形，但 finishReason / maxTokens 可控。 */
function fakeAdapter(opts: { content: string; finishReason: string; usage?: { promptTokens: number; completionTokens: number } }) {
  const calls: Array<{ maxTokens: number | undefined; temperature: number | undefined }> = [];
  const adapter = {
    async chat(req: { maxTokens?: number; temperature?: number }) {
      calls.push({ maxTokens: req.maxTokens, temperature: req.temperature });
      return { content: opts.content, usage: opts.usage ?? { promptTokens: 1888, completionTokens: 400 }, finishReason: opts.finishReason };
    },
  } as unknown as OpenAICompatibleAdapter;
  return { adapter, calls };
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
});
afterEach(() => {
  db.close();
});

describe('ReviewService · 截断识别（R138-C1）', () => {
  it('finishReason=length + 空 content → 仍 unexec（不猜测、不改判通过）', async () => {
    const { adapter } = fakeAdapter({ content: '', finishReason: 'length' });
    const svc = new ReviewService(db, { adapter });
    const result = await svc.review(FACTS, CTX, 'sync');
    expect(result.status).toBe('unexec');
    expect(result.findings).toEqual([]);
  });

  it('截断的 reason 必须点名 finishReason=length 与 completionTokens，且不再说「不是可解析的 JSON」', async () => {
    const { adapter } = fakeAdapter({ content: '', finishReason: 'length', usage: { promptTokens: 1888, completionTokens: 400 } });
    const svc = new ReviewService(db, { adapter });
    const result = await svc.review(FACTS, CTX, 'sync');
    expect(result.reason).toContain('length');
    expect(result.reason).toContain('400');
    expect(result.reason).not.toContain('不是可解析的 JSON');
  });

  it('请求 maxTokens ≥ 1600（实测 1631 才出完整 JSON；400 是硬证据）', async () => {
    const { adapter, calls } = fakeAdapter({ content: '{"status":"confirmed","findings":[]}', finishReason: 'stop' });
    const svc = new ReviewService(db, { adapter });
    await svc.review(FACTS, CTX, 'sync');
    expect(calls[0]?.maxTokens).toBeGreaterThanOrEqual(1600);
    // temperature 0 是裁判口径，不得顺手改。
    expect(calls[0]?.temperature).toBe(0);
  });

  it('finishReason=stop + 垃圾输出 → 旧 reason 不变（既有「非 JSON → unexec，不猜测」语义零变化）', async () => {
    const { adapter } = fakeAdapter({ content: '我觉得没问题', finishReason: 'stop' });
    const svc = new ReviewService(db, { adapter });
    const result = await svc.review(FACTS, CTX, 'sync');
    expect(result.status).toBe('unexec');
    expect(result.reason).toContain('不是可解析的 JSON');
    expect(result.reason).not.toContain('length');
  });

  it('截断时 usage 照常落库（审计面不撒谎）：completion_tokens=400、status=unexec、reason 含 length', async () => {
    const { adapter } = fakeAdapter({ content: '', finishReason: 'length', usage: { promptTokens: 1888, completionTokens: 400 } });
    const svc = new ReviewService(db, { adapter });
    await svc.review(FACTS, CTX, 'async');
    const row = db.get<{ completion_tokens: number; status: string; reason: string | null }>(
      'SELECT completion_tokens, status, reason FROM agent_reviews WHERE call_id = ?',
      ['call_trunc'],
    );
    expect(row?.completion_tokens).toBe(400);
    expect(row?.status).toBe('unexec');
    expect(String(row?.reason)).toContain('length');
  });

  it('完整 JSON + finishReason=stop → 正常解析（加预算不放水）', async () => {
    const { adapter } = fakeAdapter({
      content: '{"status":"underestimated","findings":[{"severity":"high","claim":"影响 12 个文件","factRef":"call_trunc"}]}',
      finishReason: 'stop',
      usage: { promptTokens: 1888, completionTokens: 1631 },
    });
    const svc = new ReviewService(db, { adapter });
    const result = await svc.review(FACTS, CTX, 'sync');
    expect(result.status).toBe('underestimated');
    expect(result.findings[0]).toMatchObject({ severity: 'high', factRef: 'call_trunc' });
    expect(result.reason).toBeUndefined();
  });
});
