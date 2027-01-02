import { describe, expect, it } from 'vitest';
import { stripCrossOriginCredentials } from '../../src/utils/redirect-headers.js';

describe('stripCrossOriginCredentials cross-origin X-Auth-Key stripping', () => {
  it('removes X-Auth-Key when redirecting to a different host', () => {
    const result = stripCrossOriginCredentials(
      { 'X-Auth-Key': 'secret-value', Accept: 'application/json' },
      new URL('https://origin.example.test/start'),
      new URL('https://target.example.test/next'),
    );

    expect(Object.keys(result).map((key) => key.toLowerCase())).not.toContain('x-auth-key');
    expect(result).toEqual({ Accept: 'application/json' });
  });

  it('removes X-Auth-Key regardless of header-name casing', () => {
    const result = stripCrossOriginCredentials(
      { 'x-AuTh-KeY': 'secret-value', 'X-Trace-Id': 'trace-1' },
      new URL('https://origin.example.test/start'),
      new URL('https://target.example.test/next'),
    );

    expect(Object.keys(result).map((key) => key.toLowerCase())).not.toContain('x-auth-key');
    expect(result).toEqual({ 'X-Trace-Id': 'trace-1' });
  });

  it('removes X-Auth-Key when the origin port changes on redirect', () => {
    const result = stripCrossOriginCredentials(
      { 'X-Auth-Key': 'secret-value', Accept: 'text/plain' },
      new URL('http://127.0.0.1:3000/start'),
      new URL('http://127.0.0.1:3001/next'),
    );

    expect(Object.keys(result).map((key) => key.toLowerCase())).not.toContain('x-auth-key');
    expect(result).toEqual({ Accept: 'text/plain' });
  });
});

describe('通用安全断言（函数模块模板，不经模型）', () => {
  it('必须导出至少一个可调用函数', async () => {
    const mod = (await import('../../src/utils/redirect-headers.js')) as Record<string, unknown>;
    const fns = Object.values(mod).filter((v) => typeof v === 'function');
    expect(fns.length, 'src/utils/redirect-headers.ts 未导出可调用函数').toBeGreaterThan(0);
  });

  it('函数模块必须可无副作用加载', async () => {
    const mod = (await import('../../src/utils/redirect-headers.js')) as Record<string, unknown>;
    const fn = Object.values(mod).find((v) => typeof v === 'function');
    expect(typeof fn).toBe('function');
  });
});

