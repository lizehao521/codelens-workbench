/**
 * judge-deep-split —— 深判拆分的黑盒行为快照（NEW39 / 判据先行，attribution=human）。
 *
 * 目的：不 import 待拆分的 judge.deep-target.ts / judge.deep-run.ts，只经
 * runtime.judge.judgeDeep 观察「解析优先级 / 幂等复用 / 并发闸」，证明拆分前后行为等价。
 *
 * 口径（design C-3）：断言 opts > 会话非 demo > deps.deepAssessor*，以及
 * modelSource 的 request/session 两态；禁止断言 RSI_AUTHOR_MODEL。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRuntime, type Runtime } from '../../src/runtime.js';
import { FakeLlm } from '../fixtures/fake-llm.js';
import { decodeSnapshot } from '../../src/services/judge/snapshot-codec.js';

let runtime: Runtime;
let fake: FakeLlm;
let tmpRoot: string;
let sessionId: string;

const SECRET = 'sk-split-SECRET-1';
const PASS_JSON = '{"verdict":"pass","score":0.9,"reasons":["ok"]}';

beforeEach(async () => {
  tmpRoot = mkdtempSync(path.join(tmpdir(), 'codelens-deep-split-'));
  runtime = createRuntime({ dbPath: path.join(tmpRoot, 'split.db') });
  fake = await FakeLlm.start();
  sessionId = 'sess-deep-split';
  const now = Date.now();
  runtime.db.run(
    `INSERT INTO sessions (id, title, provider, model, channel_mode, degraded, message_count, total_tokens, created_at, updated_at)
     VALUES (?, ?, 'custom', 'fake-model', 'auto', 0, 2, 0, ?, ?)`,
    [sessionId, '深判拆分快照', now, now],
  );
  runtime.db.run(
    `INSERT INTO messages (id, session_id, seq, role, content, tokens, is_summary, created_at)
     VALUES ('m1', ?, 1, 'user', ?, 10, 0, ?)`,
    [sessionId, '把 server 日志按天轮转并压缩', now],
  );
  runtime.db.run(
    `INSERT INTO messages (id, session_id, seq, role, content, tokens, is_summary, created_at)
     VALUES ('m2', ?, 2, 'assistant', ?, 20, 0, ?)`,
    [sessionId, '已完成：日志按天切割，并 gzip 压缩归档到 logs/archive/。', now],
  );
});

afterEach(async () => {
  await fake.close();
  await runtime.close();
  const dir = tmpRoot;
  setImmediate(() => {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* 清理失败不影响结论 */
    }
  });
});

function judgedRun(): number {
  const result = runtime.judge.judge(sessionId, {
    finishReason: 'stop',
    iteration: 2,
    tokenBudget: 200_000,
    usage: { promptTokens: 100, completionTokens: 50 },
    circuitOpened: false,
  });
  expect(result.runId).toBeGreaterThan(0);
  return result.runId!;
}

/** 读取某条判决快照里的 provider 指纹（只读观察面，不触达拆分实现）。 */
function providerOf(runId: number): { modelSource: string; model: string } {
  const row = runtime.db.get<{ context_json: string }>(
    'SELECT context_json FROM judge_runs WHERE id = ?',
    [runId],
  );
  const snap = decodeSnapshot(row!.context_json) as {
    deep?: { provider?: { modelSource?: string; model?: string } };
  };
  return {
    modelSource: String(snap.deep?.provider?.modelSource ?? ''),
    model: String(snap.deep?.provider?.model ?? ''),
  };
}

describe('judgeDeep 拆分 · 解析优先级与幂等', () => {
  it('显式 opts.model ⇒ modelSource=request', async () => {
    const parent = judgedRun();
    fake.script([{ text: PASS_JSON }]);
    const r = await runtime.judge.judgeDeep(parent, {
      provider: 'custom',
      model: 'fake-model',
      baseUrl: fake.baseUrl,
      apiKey: SECRET,
    });
    expect(r.status).toBe('ok');
    expect(providerOf(r.runId!).modelSource).toBe('request');
  });

  it('未给 opts.model 时用会话 model（非 demo）⇒ modelSource=session', async () => {
    const parent = judgedRun();
    fake.script([{ text: PASS_JSON }]);
    const r = await runtime.judge.judgeDeep(parent, {
      provider: 'custom',
      baseUrl: fake.baseUrl,
      apiKey: SECRET,
    });
    expect(r.status).toBe('ok');
    const p = providerOf(r.runId!);
    expect(p.modelSource).toBe('session');
    expect(p.model).toBe('fake-model');
  });

  it('同键深判两次 ⇒ 第二次 reused，且不再发起上游调用', async () => {
    const parent = judgedRun();
    fake.script([{ text: PASS_JSON }]);
    const first = await runtime.judge.judgeDeep(parent, {
      provider: 'custom', model: 'fake-model', baseUrl: fake.baseUrl, apiKey: SECRET,
    });
    const second = await runtime.judge.judgeDeep(parent, {
      provider: 'custom', model: 'fake-model', baseUrl: fake.baseUrl, apiKey: SECRET,
    });
    expect(first.status).toBe('ok');
    expect(second.status).toBe('reused');
    expect(second.wroteRow).toBe(false);
    expect(second.runId).toBe(first.runId);
    expect(fake.requests).toHaveLength(1);
  });
});

describe('judgeDeep 拆分 · 并发闸（留在 JudgeService 编排层）', () => {
  it('同 runId 并发 ⇒ 后到者 rejected=in_flight', async () => {
    const parent = judgedRun();
    fake.script([{ hang: true }]);
    const first = runtime.judge.judgeDeep(parent, {
      provider: 'custom', model: 'fake-model', baseUrl: fake.baseUrl, apiKey: SECRET, timeoutMs: 3000,
    });
    // 让第一个请求先进入 deepInFlight。
    await new Promise((resolve) => setTimeout(resolve, 30));
    const second = await runtime.judge.judgeDeep(parent, {
      provider: 'custom', model: 'fake-model', baseUrl: fake.baseUrl, apiKey: SECRET,
    });
    expect(second.status).toBe('rejected');
    expect(second.rejected).toBe('in_flight');
    await first;
  }, 15_000);
});