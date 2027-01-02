import { describe, expect, it } from 'vitest';
import { maskHeaders, SENSITIVE_HEADER_RE } from '../../src/tools/builtin/http-request.outcome.js';

describe('http 回声面 x-auth-key 凭据头脱敏', () => {
  it('maskHeaders 将 x-auth-key 响应头值掩码为 ***', () => {
    const masked = maskHeaders({ 'x-auth-key': 'k' });
    expect(masked['x-auth-key']).toBe('***');
  });

  it('SENSITIVE_HEADER_RE 命中 x-auth-key 键名以触发掩码', () => {
    expect(SENSITIVE_HEADER_RE.test('x-auth-key')).toBe(true);
  });

  it('maskHeaders 对 x-auth-key 不明文透传凭据值', () => {
    const masked = maskHeaders({ 'x-auth-key': 'supersecret-credential' });
    expect(masked['x-auth-key']).not.toBe('supersecret-credential');
    expect(masked['x-auth-key']).toBe('***');
  });

  it('反例：无关头与同前缀非凭据头不被误掩码', () => {
    const masked = maskHeaders({
      'x-accept': 'application/json',
      'x-request-id': 'r1',
      'x-auth-keychain-id': 'v1',
    });
    expect(masked).toEqual({
      'x-accept': 'application/json',
      'x-request-id': 'r1',
      'x-auth-keychain-id': 'v1',
    });
    expect(SENSITIVE_HEADER_RE.test('x-accept')).toBe(false);
  });
});

describe('通用安全断言（函数模块模板，不经模型）', () => {
  it('必须导出至少一个可调用函数', async () => {
    const mod = (await import('../../src/tools/builtin/http-request.outcome.js')) as Record<string, unknown>;
    const fns = Object.values(mod).filter((v) => typeof v === 'function');
    expect(fns.length, 'src/tools/builtin/http-request.outcome.ts 未导出可调用函数').toBeGreaterThan(0);
  });

  it('函数模块必须可无副作用加载', async () => {
    const mod = (await import('../../src/tools/builtin/http-request.outcome.js')) as Record<string, unknown>;
    const fn = Object.values(mod).find((v) => typeof v === 'function');
    expect(typeof fn).toBe('function');
  });
});

