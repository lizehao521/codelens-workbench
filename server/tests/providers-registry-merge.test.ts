/**
 * 判据 · provider registry 合并层字段保留（R38-C3 · 修复）。
 *
 * 背景：`mergedProvider()` 合并「静态内置 provider + 上游同步层」时手写了一个新对象，
 * 只带 id/name/baseUrl/defaultModel/docsUrl/models 六个字段 —— 把静态表上的
 * `enableEolDetection` / `probeMethod` / `probeEndpoint` / `eolDetectionRules`
 * 全部丢掉了。只要同步快照里出现与内置 provider 同 id 的条目（镜像目录常用同名 id），
 * 该 provider 的 EOL 自动探测就会静默失效（`probeAllProviders` 首行
 * `if (!provider.enableEolDetection) return;` 直接跳过），探测方法也回落 auto。
 *
 * 期望口径：合并层保留 base 的静态探测字段（同步层只覆盖展示/模型字段）；
 * 同步层独有的 provider 不被虚填内置字段。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/providers-registry-merge.test.ts
 */
import { afterEach, describe, expect, it } from 'vitest';
import { getProvider, listProviders, setSyncedProviders } from '../src/providers/registry.js';

const DEEPSEEK_MIRROR = {
  id: 'deepseek',
  name: 'DeepSeek 镜像',
  baseUrl: 'https://mirror.example/v1',
  defaultModel: 'deepseek-v3',
  docsUrl: '',
  models: [{ id: 'deepseek-v3', name: 'DeepSeek V3（镜像）' }],
};

afterEach(() => {
  setSyncedProviders([]);
});

describe('providers registry 同步层合并（R38-C3）', () => {
  it('同 id 合并：保留内置 provider 的 EOL 探测字段（enableEolDetection / probeMethod）', () => {
    setSyncedProviders([DEEPSEEK_MIRROR]);
    const p = getProvider('deepseek');
    expect(p?.name).toBe('DeepSeek 镜像');
    expect(p?.baseUrl).toBe('https://mirror.example/v1');
    expect(p?.defaultModel).toBe('deepseek-v3');
    // 静态表上的探测字段不得因合并而丢失（丢了 = EOL 探测静默失效）。
    expect(p?.enableEolDetection).toBe(true);
    expect(p?.probeMethod).toBe('models');
  });

  it('listProviders 合并视图同口径；models 按 id 合并（静态保留、同步优先）', () => {
    setSyncedProviders([DEEPSEEK_MIRROR]);
    const p = listProviders().find((x) => x.id === 'deepseek');
    expect(p?.enableEolDetection).toBe(true);
    expect(p?.probeMethod).toBe('models');
    const ids = (p?.models ?? []).map((m) => m.id);
    expect(ids).toContain('deepseek-v3');
    expect(ids).toContain('deepseek-r1'); // 静态模型仍然在
    expect(p?.models.find((m) => m.id === 'deepseek-v3')?.name).toBe('DeepSeek V3（镜像）'); // 同步优先
  });

  it('同步层独有 provider（无内置同 id）保持原样，不虚填内置探测字段', () => {
    setSyncedProviders([
      {
        id: 'openai-compatible',
        name: 'OpenAI 兼容上游',
        baseUrl: 'https://up.example/v1',
        defaultModel: 'm1',
        docsUrl: '',
        models: [{ id: 'm1', name: 'M1' }],
      },
    ]);
    const p = getProvider('openai-compatible');
    expect(p?.baseUrl).toBe('https://up.example/v1');
    expect(p?.enableEolDetection).toBeUndefined();
  });
});
