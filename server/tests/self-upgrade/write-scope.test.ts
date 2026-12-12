import { describe, expect, it } from 'vitest';
import { writeScopeFor } from '../../src/services/agent/write-guard.js';

describe('写范围锁（scope lock）', () => {
  it('未声明前缀（空/缺省）时放行，自由对话行为不变', () => {
    expect(writeScopeFor('eval/bank_ledger/impl.cjs', undefined).allowed).toBe(true);
    expect(writeScopeFor('anything/at/all.ts', null).allowed).toBe(true);
    expect(writeScopeFor('x', []).allowed).toBe(true);
  });

  it('精确匹配前缀 = 放行', () => {
    expect(writeScopeFor('eval', ['eval/']).allowed).toBe(true);
  });

  it('前缀 + 子路径 = 放行（含深层目录）', () => {
    expect(writeScopeFor('eval/bank_ledger/impl.cjs', ['eval/']).allowed).toBe(true);
    expect(writeScopeFor('eval/bank_ledger/lib/ledger.cjs', ['eval/']).allowed).toBe(true);
    expect(writeScopeFor('tests/behavior-pure.test.ts', ['tests/']).allowed).toBe(true);
  });

  it('越界路径 = 拒绝，reason 指明允许前缀', () => {
    const r = writeScopeFor('scripts/lib/fence-diag.mjs', ['eval/']);
    expect(r.allowed).toBe(false);
    expect(r.reason).toContain('scripts/lib/fence-diag.mjs');
    expect(r.reason).toContain('eval/');
  });

  it('前缀边界不被相似名前缀误匹配（/src/utils 不等于 /src/utilss）', () => {
    expect(writeScopeFor('src/utilss/x.ts', ['src/utils']).allowed).toBe(false);
    expect(writeScopeFor('src/utils/x.ts', ['src/utils']).allowed).toBe(true);
  });

  it('反斜杠归一化（Windows 路径也能判）', () => {
    expect(writeScopeFor('eval\\bank_ledger\\impl.cjs', ['eval/']).allowed).toBe(true);
  });

  it('多前缀：命中任意一个即放行', () => {
    const allow = ['eval/', 'tests/'];
    expect(writeScopeFor('eval/a.cjs', allow).allowed).toBe(true);
    expect(writeScopeFor('tests/b.test.ts', allow).allowed).toBe(true);
    expect(writeScopeFor('src/c.ts', allow).allowed).toBe(false);
  });
});