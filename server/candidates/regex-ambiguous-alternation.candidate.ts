/**
 * 候选判据（candidate，**未 promote**）：ReDoS「重叠分支」闸的可执行化。
 *
 * 为什么存在（NEW18 / G4）：`src/utils/regex-safety.ts` 这条闸此前**没有任何 vitest 判据** ——
 * 全库检索 `checkRegexPattern` / `hasAmbiguousAlternation` 在 tests/ 下 0 命中，
 * 唯一验证面是源文件尾部的一段手工命令；闸被改坏时 CI 不会红。
 *
 * 口径：断言内容逐条对应 NEW17/NEW18 的实跑回执（8 例，diff 0/8）。
 * **本 spec 文件本身未经 vitest 执行**（当前环境无 runner 权限），
 * 落在这里是为了让人能一条命令 promote 进 tests/，而不是再手抄一遍例子。
 *
 * promote 方式（人执行）：`mv server/candidates/regex-ambiguous-alternation.candidate.ts server/tests/regex-ambiguous-alternation.test.ts`
 * 运行方式（promote 后）：`cd server && npx vitest run tests/regex-ambiguous-alternation.test.ts`
 * 预期：5 个用例全绿；把 `hasPrefixOverlappingAlternatives` 的分支清洗去掉 → `(a*|a)+` 那条转红。
 */
import { describe, expect, it } from 'vitest';
import { checkRegexPattern } from '../src/utils/regex-safety.js';

type Verdict = { ok: true } | { ok: false; reason: string };
const check = checkRegexPattern as unknown as (pattern: string) => Verdict;

describe('regex safety: 重叠分支 ReDoS 闸', () => {
  it('分支互为前缀 + 无界重复 → 必须拒（(a|aa)+$）', () => {
    expect(check('(a|aa)+$').ok).toBe(false);
  });

  it('字面量分支互为前缀 → 必须拒（(foo|foobar)+）', () => {
    expect(check('(foo|foobar)+').ok).toBe(false);
  });

  it('同组内重复分支 → 必须拒（(a|a)+）', () => {
    expect(check('(a|a)+').ok).toBe(false);
  });

  it('量词分支 + 无界上下文 → 必须拒（(a*|a)+）', () => {
    // 回归信号：把 hasPrefixOverlappingAlternatives 的分支清洗去掉，这条会变 ok:true。
    expect(check('(a*|a)+').ok).toBe(false);
  });

  it('互不为前缀的普通交替不许误杀（^(a|b)+$ / ^(?:cat|cow)+$）', () => {
    expect(check('^(a|b)+$').ok).toBe(true);
    expect(check('^(?:cat|cow)+$').ok).toBe(true);
  });

  it('既有嵌套量词闸不许回退（(a+)+$ / ^(a*)*$）', () => {
    expect(check('(a+)+$').ok).toBe(false);
    expect(check('^(a*)*$').ok).toBe(false);
  });
});

describe('通用安全断言（函数模块模板，不经模型）', () => {
  it('函数模块必须可无副作用加载', async () => {
    const mod = (await import('../src/utils/regex-safety.js')) as Record<string, unknown>;
    const fns = Object.values(mod).filter((v) => typeof v === 'function');
    expect(fns.length).toBeGreaterThan(0);
  });
});