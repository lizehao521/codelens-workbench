/**
 * resolveDeepTarget 的目标解析分支 + judge.contract 纯函数边界（R150 补覆盖）。
 *
 * 为什么单独成文件：judge-deep.test.ts 已 297 行，再塞会越过 300 行棘轮；
 * 这里用内存 DB 夹具直接钉住解析层的早退分支（无语义 / 证据截断 / 凭据边界 /
 * 目录 baseUrl 兜底 / 缺 provider 或 model）与契约层边界（hostOf / clampLimit）。
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';

const SECRET = 'sk-judge-SECRET-123';
let db: Db;
let sessionId: string;

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  sessionId = 'sess-deep-target';
  const now = Date.now();
  db.run(
    `INSERT INTO sessions (id, title, provider, model, channel_mode, degraded, message_count, total_tokens, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'auto', 0, 2, 0, ?, ?)`,
    [sessionId, '深判目标解析', 'custom', 'fake-model', now, now],
  );
});

const okSnapshot = (extra: Record<string, unknown> = {}) => ({
  semantic: { goal: 'g' },
  evidence: { toolCalls: [], approvals: [] },
  ...extra,
});

async function call(
  snapshot: unknown,
  opts: Record<string, unknown> = {},
  depsExtra: Record<string, unknown> = {},
) {
  const { resolveDeepTarget } = await import('../src/services/judge/judge.deep-target.js');
  const deps = { db, toolCalls: { listBySession: () => [] }, ...depsExtra } as never;
  return resolveDeepTarget({
    deps,
    runId: 7,
    row: { session_id: sessionId } as never,
    snapshot: snapshot as never,
    opts,
  });
}

describe('resolveDeepTarget · 分支覆盖（R150）', () => {
  it('快照无语义证据 → original_not_eligible（不触上游）', async () => {
    const r = await call(okSnapshot({ semantic: null }), { apiKey: SECRET });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.result.status).toBe('unexec');
      expect(r.result.failure).toBe('original_not_eligible');
      expect(r.result.reasons).toEqual(['original_not_eligible']);
    }
  });

  it('证据被截断 → original_not_eligible + reason=evidence_truncated', async () => {
    const r = await call(okSnapshot({ evidence: { truncated: true } }), { apiKey: SECRET });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.result.reasons).toEqual(['evidence_truncated']);
      expect(r.result.reason).toBe('evidence_truncated');
    }
  });

  it('客户端自带 baseUrl 时不得回退服务端 key（防 key 外泄）', async () => {
    const r = await call(okSnapshot(), { baseUrl: 'https://evil.example/v1' }, { serverApiKey: 'sk-server' });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.result.failure).toBe('not_configured');
      expect(r.result.reason).toBe('client_baseurl_requires_client_key');
    }
  });

  it('自定义 provider 无 baseUrl → custom_baseurl_unknown（目录解析抛错被吞，不冒进）', async () => {
    const r = await call(okSnapshot(), { apiKey: SECRET }, { deepAssessorProvider: 'no-such-provider' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.result.reason).toBe('custom_baseurl_unknown');
  });

  it('provider 在目录内时 resolveBaseUrl 兜底成功（baseUrl 由 registry 解析）', async () => {
    const r = await call(okSnapshot(), { provider: 'deepseek', apiKey: SECRET });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.target.providerId).toBe('deepseek');
      expect(r.target.baseUrl.startsWith('https://')).toBe(true);
      expect(r.target.fingerprint.baseUrlHost.length).toBeGreaterThan(0);
    }
  });

  it('缺 provider 或 model → no_provider_or_model', async () => {
    const { resolveDeepTarget } = await import('../src/services/judge/judge.deep-target.js');
    const r = resolveDeepTarget({
      deps: { db, toolCalls: { listBySession: () => [] } } as never,
      runId: 7,
      row: { session_id: 'no-such-session' } as never,
      snapshot: okSnapshot() as never,
      opts: { apiKey: SECRET },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.result.reason).toBe('no_provider_or_model');
  });
});

describe('judge.contract 纯函数边界（R150）', () => {
  it('hostOf 对非法 URL 返回 invalid（不抛异常），合法 URL 剥掉 userinfo/path', async () => {
    const { hostOf } = await import('../src/services/judge/judge.contract.js');
    expect(hostOf('not a url')).toBe('invalid');
    expect(hostOf('https://user:pass@api.example.com/v1?x=1')).toBe('api.example.com');
  });

  it('clampLimit 对非有限数回落默认值，越界夹到 [1, 200]', async () => {
    const { clampLimit } = await import('../src/services/judge/judge.contract.js');
    expect(clampLimit(Number.NaN)).toBe(50);
    expect(clampLimit(Number.POSITIVE_INFINITY)).toBe(50);
    expect(clampLimit(0)).toBe(1);
    expect(clampLimit(999)).toBe(200);
  });
});
