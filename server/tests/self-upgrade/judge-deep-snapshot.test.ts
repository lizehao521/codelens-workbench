/**
 * judgeDeep 行为快照（R25-02 第四刀，NEW36）。
 *
 * 目的：在把 runDeep / findReusableDeep 搬出 judge.service.ts 之前与之后，
 * 用同一组断言锁住「定档」的确定性分支——这些分支不依赖 LLM，必须逐字段稳定。
 *
 * 覆盖的定档分支（全部在调用 LLM 之前返回）：
 *  - 无凭证 → not_configured / no_server_credential
 *  - 有凭证但 custom provider 无 baseUrl → not_configured / custom_baseurl_unknown
 *  - 返回对象键集合稳定（防止搬运时漏字段或多字段）
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRuntime, type Runtime } from '../../src/runtime.js';

let runtime: Runtime;
let tmpRoot: string;
let sessionId: string;

beforeEach(async () => {
  tmpRoot = mkdtempSync(path.join(tmpdir(), 'codelens-deep-snap-'));
  runtime = createRuntime({ dbPath: path.join(tmpRoot, 'snap.db') });
  sessionId = 'sess-deep-snap';
  const now = Date.now();
  runtime.db.run(
    `INSERT INTO sessions (id, title, provider, model, channel_mode, degraded, message_count, total_tokens, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'auto', 0, 2, 0, ?, ?)`,
    [sessionId, '深判快照', 'custom', 'fake-model', now, now],
  );
  runtime.db.run(
    `INSERT INTO messages (id, session_id, seq, role, content, tokens, is_summary, created_at)
     VALUES (?, ?, 1, 'user', ?, 10, 0, ?)`,
    ['m1', sessionId, '把 server 日志按天轮转并压缩', now],
  );
  runtime.db.run(
    `INSERT INTO messages (id, session_id, seq, role, content, tokens, is_summary, created_at)
     VALUES (?, ?, 2, 'assistant', ?, 20, 0, ?)`,
    ['m2', sessionId, '已完成：日志按天切割，并 gzip 压缩归档到 logs/archive/。', now],
  );
});

afterEach(async () => {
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

/** 跑一次规则判决，返回它的 runId（深判的父行）。 */
function judgedRun(): number {
  const result = runtime.judge.judge(sessionId, {
    provider: 'custom',
    model: 'fake-model',
    finishReason: 'stop',
    toolCalls: [],
    approvals: [],
  });
  return result.runId;
}

describe('judgeDeep · 定档快照', () => {
  it('无凭证时返回 not_configured / no_server_credential', async () => {
    const runId = judgedRun();
    const r = await runtime.judge.judgeDeep(runId, {});
    expect(r.status).toBe('unexec');
    expect(r.failure).toBe('not_configured');
    expect(r.reason).toBe('no_server_credential');
    expect(r.reasons).toEqual(['no_server_credential']);
    expect(r.runId).toBeNull();
    expect(r.deep).toBeNull();
    expect(r.reused).toBe(false);
    expect(r.wroteRow).toBe(false);
    expect(r.tier).toBe('deep');
    expect(r.parentRun).toBe(runId);
  });

  it('有凭证但 custom provider 无 baseUrl 时返回 custom_baseurl_unknown', async () => {
    const runId = judgedRun();
    const r = await runtime.judge.judgeDeep(runId, { apiKey: 'sk-snapshot-x' });
    expect(r.status).toBe('unexec');
    expect(r.failure).toBe('not_configured');
    expect(r.reason).toBe('custom_baseurl_unknown');
    expect(r.reasons).toEqual(['custom_baseurl_unknown']);
    expect(r.wroteRow).toBe(false);
  });

  it('返回对象键集合稳定（搬运不得增删字段）', async () => {
    const runId = judgedRun();
    const r = await runtime.judge.judgeDeep(runId, {});
    expect(Object.keys(r).sort()).toEqual(
      [
        'deep',
        'failure',
        'parentRun',
        'reason',
        'reasons',
        'reused',
        'runId',
        'status',
        'tier',
        'wroteRow',
      ].sort(),
    );
  });

  it('两次调用同一 runId 的 unexec 结论一致（幂等，不写行）', async () => {
    const runId = judgedRun();
    const a = await runtime.judge.judgeDeep(runId, {});
    const b = await runtime.judge.judgeDeep(runId, {});
    expect(b).toEqual(a);
    expect(b.wroteRow).toBe(false);
  });
});
