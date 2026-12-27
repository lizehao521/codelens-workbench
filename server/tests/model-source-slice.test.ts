/**
 * 判据 · 模型目录同步 Key 的回退语义（R82-C4 · 2026-12-27）
 *
 * 背景：`MODEL_SOURCE_API_KEY` 这 4 行由提交 eadbbc8 被动携带进 `env.ts`，
 * 使 `env.ts` 实测 473 行 > 棘轮上限 469，`file-size-ratchet.test.ts` 直接红。
 * 按棘轮铁律「上限只能下调，不能上调」，正确修法是把这 4 行迁出到
 * `env-model-source-slice.ts`（与 `env-agent-slice.ts` 同一模式）。
 *
 * 本文件钉住迁移后的**语义不变**（精炼/重构铁律：零行为变化）：
 *   1. `MODEL_SOURCE_API_KEY` 非空 → 用它；
 *   2. `MODEL_SOURCE_API_KEY` 空 → 回退 `OPENROUTER_API_KEY`；
 *   3. 两者都空 → 空串（不抛、不 undefined）；
 *   4. 两侧都 trim（前后空白不得漏进 Bearer 头）。
 *
 * 无此判据时，迁移是否保住回退语义只能靠人眼 —— 属"函数有、闸没接"的缺口。
 */
import { describe, it, expect } from 'vitest';
import { mapModelSourceSliceConfig } from '../src/config/env-model-source-slice.js';

describe('模型目录同步 Key · 回退语义（R82-C4 迁移后不变）', () => {
  it('MODEL_SOURCE_API_KEY 非空 → 优先用它', () => {
    const r = mapModelSourceSliceConfig({
      MODEL_SOURCE_API_KEY: 'ms-key',
      OPENROUTER_API_KEY: 'or-key',
    });
    expect(r.modelSourceApiKey).toBe('ms-key');
  });

  it('MODEL_SOURCE_API_KEY 为空 → 回退 OPENROUTER_API_KEY', () => {
    const r = mapModelSourceSliceConfig({
      MODEL_SOURCE_API_KEY: '',
      OPENROUTER_API_KEY: 'or-key',
    });
    expect(r.modelSourceApiKey).toBe('or-key');
  });

  it('两者都空 → 空串（不抛、不 undefined）', () => {
    const r = mapModelSourceSliceConfig({
      MODEL_SOURCE_API_KEY: '',
      OPENROUTER_API_KEY: '',
    });
    expect(r.modelSourceApiKey).toBe('');
  });

  it('两侧都 trim（前后空白不得漏进 Bearer 头）', () => {
    const r = mapModelSourceSliceConfig({
      MODEL_SOURCE_API_KEY: '  ms-key  ',
      OPENROUTER_API_KEY: '  or-key  ',
    });
    expect(r.modelSourceApiKey).toBe('ms-key');
  });

  it('只有空白的 MODEL_SOURCE_API_KEY 视同为空 → 回退', () => {
    const r = mapModelSourceSliceConfig({
      MODEL_SOURCE_API_KEY: '   ',
      OPENROUTER_API_KEY: 'or-key',
    });
    expect(r.modelSourceApiKey).toBe('or-key');
  });
});
