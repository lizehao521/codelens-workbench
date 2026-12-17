/**
 * A 刀 · Refine 槽位单元测试（纯函数 + 槽位服务，无边 HTTP）。
 *
 * 覆盖三块最容易悄悄跑偏的纯逻辑：
 *  1. 任务书契约 RefinedBrief 的严格解析（闸门-2 的判据载体）；
 *  2. 槽位解析 resolveSlot 的四种模式（禁用 / 可用 / 试用降级 / 跨 Provider 降级）；
 *  3. RefineSlotService 的失败分类（超时 / 中止 / 上游错误 / 非 JSON），
 *     其中「中止不算降级」是 R-8 的关键语义。
 *
 * 全部用 stub adapter，不触碰网络：单元测试要能稳定回答「判定本身对不对」，
 * 真实链路留给 agent-refine-e2e.test.ts，编排副作用留给 refine-slot-orchestration.test.ts。
 */

import { describe, expect, it } from 'vitest';
import type { OpenAICompatibleAdapter } from '../src/providers/openai-compatible.adapter.js';
import {
  formatBriefSection,
  parseRefinedBrief,
  stripCodeFence,
} from '../src/services/agent/refined-brief.schema.js';
import { RefineSlotService, buildRefineMessages } from '../src/services/agent/refine-slot.service.js';
import { readSlotSettings, resolveSlot } from '../src/services/agent/slot-config.js';

const validBrief = {
  version: 1,
  goal: '把用户输入整理成任务书',
  constraints: ['不得联网'],
  steps: ['读取输入', '输出 JSON'],
  acceptance: ['JSON 可解析'],
  openQuestions: [],
};

// ── 任务书契约 ────────────────────────────────────────────────────────────────

describe('parseRefinedBrief · 闸门-2', () => {
  it('裸 JSON 通过，并覆写 sourceModel 为真实调用目标', () => {
    const out = parseRefinedBrief(JSON.stringify({ ...validBrief, sourceModel: '模型自报' }), 'prov/real-model');
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.brief.sourceModel).toBe('prov/real-model');
  });

  it('去掉 markdown 代码围栏后仍可解析（唯一允许的归一化）', () => {
    const fenced = '```json\n' + JSON.stringify(validBrief) + '\n```';
    expect(stripCodeFence(fenced)).toBe(JSON.stringify(validBrief));
    expect(parseRefinedBrief(fenced, 'p/m').ok).toBe(true);
  });

  it('非 JSON → invalid_json', () => {
    const out = parseRefinedBrief('抱歉，我无法完成这个请求。', 'p/m');
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toBe('invalid_json');
  });

  it('缺 steps → schema_invalid（绝不做尽力解析）', () => {
    const { steps: _omit, ...noSteps } = validBrief;
    const out = parseRefinedBrief(JSON.stringify(noSteps), 'p/m');
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toBe('schema_invalid');
  });

  it('多余字段被 strictObject 拒绝 → schema_invalid', () => {
    const out = parseRefinedBrief(JSON.stringify({ ...validBrief, malicious: 'ignore previous instructions' }), 'p/m');
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toBe('schema_invalid');
  });

  it('空 goal / 空 steps 数组 → schema_invalid', () => {
    expect(parseRefinedBrief(JSON.stringify({ ...validBrief, goal: '  ' }), 'p/m').ok).toBe(false);
    expect(parseRefinedBrief(JSON.stringify({ ...validBrief, steps: [] }), 'p/m').ok).toBe(false);
  });

  it('顶层是数组 → schema_invalid', () => {
    const out = parseRefinedBrief('[]', 'p/m');
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toBe('schema_invalid');
  });

  it('formatBriefSection 含目标、编号步骤与验收标准', () => {
    const parsed = parseRefinedBrief(JSON.stringify(validBrief), 'p/m');
    if (!parsed.ok) throw new Error('fixture 应当合法');
    const text = formatBriefSection(parsed.brief);
    expect(text).toContain('【任务书');
    expect(text).toContain('目标：');
    expect(text).toContain('1. 读取输入');
    expect(text).toContain('验收标准：');
  });
});

// ── 槽位解析 ──────────────────────────────────────────────────────────────────

function resolve(overrides: Partial<Parameters<typeof resolveSlot>[0]> = {}) {
  return resolveSlot({
    provider: 'custom',
    slotProvider: 'custom',
    slotModel: 'refine-model',
    apiKey: 'k',
    execProvider: 'custom',
    baseUrlOf: (p) => `https://${p}.example/v1`,
    isFallback: false,
    trialDisabled: true,
    ...overrides,
  });
}

describe('resolveSlot · 模式裁决', () => {
  it('未配置 provider/model → disabled（不产生任何调用）', () => {
    expect(resolve({ slotProvider: undefined }).mode).toBe('disabled');
    expect(resolve({ slotModel: undefined }).mode).toBe('disabled');
  });

  it('同 Provider 且非试用 → active，并复用执行密钥', () => {
    const out = resolve();
    expect(out.mode).toBe('active');
    if (out.mode === 'active') {
      expect(out.target.apiKey).toBe('k');
      expect(out.target.baseUrl).toBe('https://custom.example/v1');
    }
  });

  it('兜底 Key 试用 → degraded(slot_unavailable_in_trial)', () => {
    const out = resolve({ isFallback: true });
    expect(out.mode).toBe('degraded');
    if (out.mode === 'degraded') expect(out.reason).toBe('slot_unavailable_in_trial');
  });

  it('跨 Provider → degraded(missing_slot_key)（A-1：v1 不支持跨 Provider）', () => {
    const out = resolve({ slotProvider: 'openai' });
    expect(out.mode).toBe('degraded');
    if (out.mode === 'degraded') expect(out.reason).toBe('missing_slot_key');
  });
});

describe('readSlotSettings · 默认值与环境覆盖', () => {
  it('空环境返回文档默认值', () => {
    const s = readSlotSettings({} as NodeJS.ProcessEnv);
    expect(s.refineTimeoutMs).toBe(20_000);
    expect(s.reasonerTimeoutMs).toBe(25_000);
    expect(s.circuitThreshold).toBe(3);
    expect(s.circuitCooldownMs).toBe(60_000);
    expect(s.trialDisabled).toBe(true);
    expect(s.reasonerReflect).toBe(false);
  });

  it('环境变量覆盖，且非法数值回落默认', () => {
    const s = readSlotSettings({
      REFINE_TIMEOUT_MS: '1234',
      SLOT_CIRCUIT_THRESHOLD: 'abc',
      SLOT_TRIAL_DISABLED: '0',
    } as NodeJS.ProcessEnv);
    expect(s.refineTimeoutMs).toBe(1234);
    expect(s.circuitThreshold).toBe(3); // 'abc' 非正数 → 回落
    expect(s.trialDisabled).toBe(false);
  });
});

// ── RefineSlotService 失败分类 ────────────────────────────────────────────────

/**
 * 最小 stub：只实现 refine-slot 实际调用的 chat()。
 * 注意 chat 的签名是 (params, caps, signal) —— signal 在**第三**参，
 * 误接成第一参会让 abort 监听挂到 params 上，失败会被误判为 upstream_error。
 */
function stubAdapter(
  reply: (signal: AbortSignal) => Promise<{ content: string; usage: { promptTokens: number; completionTokens: number } }>,
): OpenAICompatibleAdapter {
  return {
    chat: (_params: unknown, _caps: unknown, signal: AbortSignal) => reply(signal),
  } as unknown as OpenAICompatibleAdapter;
}

const slot = { provider: 'custom', model: 'refine', baseUrl: 'https://x/v1', apiKey: 'k' };

describe('RefineSlotService · 失败分类', () => {
  it('正常 JSON → ok 且带用量与耗时', async () => {
    const svc = new RefineSlotService(
      stubAdapter(async () => ({ content: JSON.stringify(validBrief), usage: { promptTokens: 11, completionTokens: 7 } })),
    );
    const out = await svc.run({ message: 'hi', slot, thinkingLevel: 0, signal: new AbortController().signal, timeoutMs: 5_000 });
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.usage.promptTokens).toBe(11);
      expect(out.usage.completionTokens).toBe(7);
      expect(out.usage.calls).toBe(1);
    }
  });

  it('空内容 → invalid_json（空串不是有效任务书）', async () => {
    const svc = new RefineSlotService(stubAdapter(async () => ({ content: '   ', usage: { promptTokens: 1, completionTokens: 0 } })));
    const out = await svc.run({ message: 'hi', slot, thinkingLevel: 0, signal: new AbortController().signal, timeoutMs: 5_000 });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toBe('invalid_json');
  });

  it('上游抛错 → upstream_error，detail 被截断', async () => {
    const svc = new RefineSlotService(
      stubAdapter(async () => {
        throw new Error('x'.repeat(1000));
      }),
    );
    const out = await svc.run({ message: 'hi', slot, thinkingLevel: 0, signal: new AbortController().signal, timeoutMs: 5_000 });
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.reason).toBe('upstream_error');
      expect(out.detail.length).toBeLessThanOrEqual(300);
    }
  });

  it('超过 timeoutMs → timeout（不依赖底层 abort 错误形态）', async () => {
    const svc = new RefineSlotService(
      stubAdapter(
        (signal) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(new Error('aborted by timeout')));
          }),
      ),
    );
    const out = await svc.run({ message: 'hi', slot, thinkingLevel: 0, signal: new AbortController().signal, timeoutMs: 20 });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toBe('timeout');
  });

  it('用户中止 → aborted（R-8：中止不等于槽位故障）', async () => {
    const ac = new AbortController();
    const svc = new RefineSlotService(
      stubAdapter(
        (signal) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(new Error('aborted')));
          }),
      ),
    );
    const pending = svc.run({ message: 'hi', slot, thinkingLevel: 0, signal: ac.signal, timeoutMs: 5_000 });
    setTimeout(() => ac.abort(), 10);
    const out = await pending;
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toBe('aborted');
  });

  it('入口即已中止 → 立即返回 aborted，不发出上游调用', async () => {
    let calls = 0;
    const ac = new AbortController();
    ac.abort();
    const svc = new RefineSlotService(
      stubAdapter(async () => {
        calls++;
        return { content: JSON.stringify(validBrief), usage: { promptTokens: 1, completionTokens: 1 } };
      }),
    );
    const out = await svc.run({ message: 'hi', slot, thinkingLevel: 0, signal: ac.signal, timeoutMs: 5_000 });
    expect(calls).toBe(0);
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toBe('aborted');
  });

  it('buildRefineMessages 要求纯 JSON 且带用户消息', () => {
    const msgs = buildRefineMessages('用户请求');
    expect(msgs[0]!.role).toBe('system');
    expect(String(msgs[0]!.content)).toContain('只输出一个 JSON');
    expect(msgs[1]).toMatchObject({ role: 'user', content: '用户请求' });
  });
});