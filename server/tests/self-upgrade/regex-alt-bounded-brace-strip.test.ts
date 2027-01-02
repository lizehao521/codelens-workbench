import { describe, expect, it } from 'vitest';
import { hasAmbiguousAlternation } from '../../src/utils/regex-alternation.js';

describe('hasAmbiguousAlternation keeps bounded brace quantifiers', () => {
  it('returns false for (a{2}|ab)+ where branches really diverge at the 2nd character', () => {
    expect(hasAmbiguousAlternation('(a{2}|ab)+')).toBe(false);
  });

  it('returns false for (a{2,3}|ab)+ with a bounded {n,m} quantifier', () => {
    expect(hasAmbiguousAlternation('(a{2,3}|ab)+')).toBe(false);
  });

  it('returns false for (ab{2}|abc)+ where the stripped branches only share a prefix by brace stripping', () => {
    expect(hasAmbiguousAlternation('(ab{2}|abc)+')).toBe(false);
  });
});

describe('通用安全断言（函数模块模板，不经模型）', () => {
  it('必须导出至少一个可调用函数', async () => {
    const mod = (await import('../../src/utils/regex-alternation.js')) as Record<string, unknown>;
    const fns = Object.values(mod).filter((v) => typeof v === 'function');
    expect(fns.length, 'src/utils/regex-alternation.ts 未导出可调用函数').toBeGreaterThan(0);
  });

  it('函数模块必须可无副作用加载', async () => {
    const mod = (await import('../../src/utils/regex-alternation.js')) as Record<string, unknown>;
    const fn = Object.values(mod).find((v) => typeof v === 'function');
    expect(typeof fn).toBe('function');
  });
});

