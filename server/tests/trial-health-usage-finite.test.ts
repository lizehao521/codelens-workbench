/**
 * 轮 48 · R48-C1 判据：TrialHealthService.readUsage 的 token 数值口径 = **有限非负**。
 *
 * 试用探测直读上游响应 `payload.usage`（不经 adapter 的 finiteTokenCount），
 * 旧守卫只写 `typeof usage.prompt_tokens === 'number' ? … : 0` →
 *   · `{"prompt_tokens":-5}`：负 token 账经 GET /agent/trial-status 的
 *     `trialUpstream.health.tokens` 吐给前端（诊断面出现负数）；
 *   · `{"prompt_tokens":1e999}`：JSON.parse → Infinity，`res.json()` 再序列化成
 *     **null**（client 契约 `tokens: { promptTokens: number; … }` 被破）。
 * 与 R46-C2（usage_json 读侧）/ R47-C1（校准地板）/ R47-C2（adapter 入口）同口径：
 * 只认 `Number.isFinite(v) && v >= 0`，其余当「没给」→ 0。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/trial-health-usage-finite.test.ts
 */
import { describe, expect, it } from 'vitest';
import { TrialHealthService } from '../src/services/agent/trial-health.service.js';

function serviceWith(usageBody: string): TrialHealthService {
  const fetchFn = (async () =>
    new Response(usageBody, {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })) as unknown as typeof fetch;
  return new TrialHealthService({
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'sk-test',
    model: 'probe-model',
    fetchFn,
  });
}

describe('R48-C1 · 试用探测 usage 读侧：负值 / 1e999 一律当「没给」', () => {
  it('负 prompt_tokens / completion_tokens 不得当账单（按 0，而不是 -5 / -1）', async () => {
    const state = await serviceWith(
      JSON.stringify({ usage: { prompt_tokens: -5, completion_tokens: -1 } }),
    ).checkOnce();
    expect(state.status).toBe('ok');
    expect(state.tokens).toEqual({ promptTokens: 0, completionTokens: 0 });
  });

  it('1e999（→ Infinity）不得当账单（按 0），同 payload 的合法 completion 保留', async () => {
    // payload 必须是**原始 JSON 文本**：JS 侧写 1e999 再 JSON.stringify 会变成 null。
    const state = await serviceWith(
      '{"usage":{"prompt_tokens":1e999,"completion_tokens":2}}',
    ).checkOnce();
    expect(state.tokens).toEqual({ promptTokens: 0, completionTokens: 2 });
  });

  it('非数字（字符串 / null）按 0（不是拼串 / NaN）', async () => {
    const state = await serviceWith(
      JSON.stringify({ usage: { prompt_tokens: '12', completion_tokens: null } }),
    ).checkOnce();
    expect(state.tokens).toEqual({ promptTokens: 0, completionTokens: 0 });
  });

  it('正常账单零漂移（合法正值原样保留）', async () => {
    const state = await serviceWith(
      JSON.stringify({ usage: { prompt_tokens: 3, completion_tokens: 1 } }),
    ).checkOnce();
    expect(state.tokens).toEqual({ promptTokens: 3, completionTokens: 1 });
  });

  it('无 usage 字段 → tokens 仍为 null（不假造 0 账单）', async () => {
    const state = await serviceWith(JSON.stringify({ id: 'x' })).checkOnce();
    expect(state.status).toBe('ok');
    expect(state.tokens).toBeNull();
  });
});
