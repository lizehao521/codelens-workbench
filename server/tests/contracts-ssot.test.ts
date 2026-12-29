/**
 * 批次 2.2「契约单一来源」服务端判据。
 *
 * 背景：跨端契约唯一来源位于 `src/types/contracts/*`（纯类型/常量，无运行依赖）。
 * 服务端 zod schema / 任务提示词 / SSE 事件 / 运行报告类型必须消费该契约，
 * 不得再各写一份枚举或字段清单。本文件把「契约 ↔ 服务端消费面」的绑定钉死：
 *  - a/b：字段清单（AgentStream / PatchSession）与服务端 schema 的 key 集合完全一致，
 *         任一方新增或漏字段即红；
 *  - c：幽灵字段行为钉 —— 只发 channelMode 的 PATCH 必须被拒；可更新字段各自单独出现都能通过 refine；
 *  - d：channelMode 枚举单源（CHANNEL_MODES 每个值收、非法值拒）；
 *  - e：槽位降级原因恰好为既有 8 项（契约数组被增减而不更新测试时即红）。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/contracts-ssot.test.ts
 */
import { describe, expect, it } from 'vitest';
import { AgentRequestSchema } from '../src/validators/agent.schema.js';
import { PatchSessionSchema } from '../src/validators/session.schema.js';
import { AGENT_STREAM_REQUEST_FIELDS } from '../src/types/contracts/agent-stream.js';
import {
  CHANNEL_MODES,
  PATCH_SESSION_FIELDS,
  THINKING_LEVEL_MAX,
  THINKING_LEVEL_MIN,
  THINKING_LEVEL_VALUES,
  clampThinkingLevel,
} from '../src/types/contracts/session.js';
import { SLOT_DEGRADE_REASONS } from '../src/types/contracts/slots.js';

const sorted = (values: readonly string[]): string[] => [...values].sort();

describe('契约单一来源：字段清单 ↔ zod schema', () => {
  it('AgentRequestSchema 字段集与 AGENT_STREAM_REQUEST_FIELDS 完全一致（a）', () => {
    const schemaKeys = Object.keys(AgentRequestSchema.shape);
    expect(sorted(schemaKeys)).toEqual(sorted(AGENT_STREAM_REQUEST_FIELDS));
    // 契约声明「顺序与 AgentRequestSchema 定义顺序一致」，一并钉住，防止顺序漂移。
    expect(schemaKeys).toEqual([...AGENT_STREAM_REQUEST_FIELDS]);
  });

  it('PatchSessionSchema 字段集与 PATCH_SESSION_FIELDS 完全一致（b）', () => {
    const schemaKeys = Object.keys(PatchSessionSchema.shape);
    expect(sorted(schemaKeys)).toEqual(sorted(PATCH_SESSION_FIELDS));
  });
});

describe('幽灵字段行为钉：PATCH /sessions 只认 PATCH_SESSION_FIELDS', () => {
  it('只发 channelMode 必须被拒（c）', () => {
    expect(PatchSessionSchema.safeParse({ channelMode: 'native' }).success).toBe(false);
  });

  it('空对象被 refine 拒绝（c）', () => {
    expect(PatchSessionSchema.safeParse({}).success).toBe(false);
  });

  it('PATCH_SESSION_FIELDS 每个字段单独出现都能通过 refine（c）', () => {
    const validSample: Record<(typeof PATCH_SESSION_FIELDS)[number], unknown> = {
      title: '新标题',
      provider: 'xfyun',
      model: 'spark-x2.6',
      thinkingLevel: 1,
      project: 'demo',
    };
    for (const field of PATCH_SESSION_FIELDS) {
      expect(Object.prototype.hasOwnProperty.call(validSample, field), `缺少 ${field} 的合法样例`).toBe(true);
      const result = PatchSessionSchema.safeParse({ [field]: validSample[field] });
      expect(result.success, `${field} 单独出现应通过`).toBe(true);
    }
  });
});

describe('channelMode 枚举单源 = CHANNEL_MODES', () => {
  it('native 通过且原样输出（d）', () => {
    const result = AgentRequestSchema.safeParse({
      provider: 'p',
      model: 'm',
      message: 'hi',
      channelMode: 'native',
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.channelMode).toBe('native');
  });

  it('非法值 bogus 被拒（d）', () => {
    const result = AgentRequestSchema.safeParse({
      provider: 'p',
      model: 'm',
      message: 'hi',
      channelMode: 'bogus',
    });
    expect(result.success).toBe(false);
  });

  it('CHANNEL_MODES 每个值都通过（d）', () => {
    for (const mode of CHANNEL_MODES) {
      const result = AgentRequestSchema.safeParse({
        provider: 'p',
        model: 'm',
        message: 'hi',
        channelMode: mode,
      });
      expect(result.success, `channelMode=${mode} 应通过`).toBe(true);
      if (result.success) expect(result.data.channelMode).toBe(mode);
    }
  });

  it('缺省 channelMode 由 schema 默认值补齐为 auto（d）', () => {
    const result = AgentRequestSchema.safeParse({ provider: 'p', model: 'm', message: 'hi' });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.channelMode).toBe('auto');
  });
});

describe('thinkingLevel 取值域单源 = THINKING_LEVEL_VALUES', () => {
  it('契约档位是连续整数 0..3（clamp 与本组边界断言的前提）', () => {
    expect([...THINKING_LEVEL_VALUES]).toEqual([0, 1, 2, 3]);
    expect(THINKING_LEVEL_MIN).toBe(0);
    expect(THINKING_LEVEL_MAX).toBe(3);
  });

  it('clampThinkingLevel：越界夹到边界，界内原样返回', () => {
    expect(clampThinkingLevel(-5)).toBe(0);
    expect(clampThinkingLevel(9)).toBe(3);
    expect(clampThinkingLevel(0)).toBe(0);
    expect(clampThinkingLevel(3)).toBe(3);
    expect(clampThinkingLevel(2)).toBe(2);
  });

  it('AgentRequestSchema 与 PatchSessionSchema 同口径：0/3 收，-1/4/1.5/字符串拒', () => {
    const base = { provider: 'p', model: 'm', message: 'hi' };
    for (const ok of [0, 3]) {
      expect(AgentRequestSchema.safeParse({ ...base, thinkingLevel: ok }).success, `agent ${ok}`).toBe(true);
      expect(PatchSessionSchema.safeParse({ thinkingLevel: ok }).success, `patch ${ok}`).toBe(true);
    }
    for (const bad of [-1, 4, 1.5, '1', null]) {
      expect(AgentRequestSchema.safeParse({ ...base, thinkingLevel: bad }).success, `agent ${String(bad)}`).toBe(false);
      expect(PatchSessionSchema.safeParse({ thinkingLevel: bad }).success, `patch ${String(bad)}`).toBe(false);
    }
  });
});

describe('槽位降级原因单源 = SLOT_DEGRADE_REASONS', () => {
  it('恰为既有 8 项（e）', () => {
    const expected = [
      'timeout',
      'upstream_error',
      'invalid_json',
      'schema_invalid',
      'empty',
      'circuit_open',
      'missing_slot_key',
      'slot_unavailable_in_trial',
    ];
    expect(SLOT_DEGRADE_REASONS.length).toBe(8);
    expect(sorted(SLOT_DEGRADE_REASONS)).toEqual(sorted(expected));
  });
});
