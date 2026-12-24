/**
 * 判据 · ReDoS 输入闸（`utils/regex-safety.ts` + `utils/regex-alternation.ts`）。
 *
 * 为什么补这份判据：`checkRegexPattern` 是 `code.search(regex:true)` 在 `new RegExp`
 * **之前**唯一的一道闸（灾难性回溯会让单线程事件循环停摆，30s 工具超时也救不了）。
 * 此前 tests/ 下对 `checkRegexPattern` / `hasAmbiguousAlternation` 是 **0 命中**
 * （regex-safety.ts 尾部自认 G4 缺口），把任一分支删掉全量用例照样绿。
 *
 * 口径：文件头写明「宁可少放行」——保守误拒有意的（`(?:x(a+))*`），但**精确误拒**
 * （量词必须紧邻组，如 `(a|aa) +` 不应被当成无界重复）不在保守范围内。
 */
import { describe, expect, it } from 'vitest';
import {
  MAX_REGEX_PATTERN_LENGTH,
  checkRegexPattern,
  hasNestedUnboundedQuantifier,
} from '../src/utils/regex-safety.js';
import { hasAmbiguousAlternation, isUnboundedBraceQuantifier } from '../src/utils/regex-alternation.js';
import { codeSearchTool } from '../src/tools/builtin/code-search.tool.js';

const ctx = {
  sessionId: 's',
  toolCallId: 't',
  callId: 'c',
  iteration: 1,
  sandboxRoot: process.cwd(),
  signal: new AbortController().signal,
  reportProgress: () => {},
};

describe('regex-safety · 嵌套无界量词闸（必拒）', () => {
  const mustReject = [
    '(a+)+$',
    '((a+))*',
    '((a+)?)*',
    '(((a+)))*',
    '(?:a+)+',
    '(a+){2,}',
    '^(a*)*$',
    '((a{1,5})+)+',
    '(a+)(b+)+',
  ];

  it.each(mustReject)('否认灾难性形状：%s', (pattern) => {
    expect(hasNestedUnboundedQuantifier(pattern)).toBe(true);
    const v = checkRegexPattern(pattern);
    expect(v.ok).toBe(false);
  });
});

describe('regex-safety · 重叠分支闸（必拒）', () => {
  const mustReject = ['(a|aa)+', '(foo|foobar){2,}', '(a|a)+', '(a*|a)+', '(?:a|aa)*', '^(a|aa){2,}$'];

  it.each(mustReject)('否认重叠分支 + 无界重复：%s', (pattern) => {
    expect(hasAmbiguousAlternation(pattern)).toBe(true);
    const v = checkRegexPattern(pattern);
    expect(v.ok).toBe(false);
  });

  it('纯交替形状的拒因指向「重叠分支」（(a*|a)+ 会被嵌套闸先截住，拒因不同但同样红）', () => {
    for (const pattern of ['(a|aa)+', '(foo|foobar){2,}', '(a|aa){2,}']) {
      const v = checkRegexPattern(pattern);
      expect(v.ok).toBe(false);
      if (!v.ok) expect(v.reason).toContain('重叠分支');
    }
  });
});

describe('regex-safety · 必须放行（不许误杀）', () => {
  const mustAccept = [
    '^(a|b)+$',
    '^(?:cat|cow)+$',
    '[\\s#>*\\-]+',
    '(ab){2,5}+',
    '(a{2})+',
    '.*',
    '(a+)(x)*',
    'function (alpha|beta)',
    // 量词必须紧邻组：下面两条只量化空格，组本身没被无界重复 → 安全，必须放行。
    '(a|aa) +',
    '(a|aa)  {2,}',
  ];

  it.each(mustAccept)('放行安全模式：%s', (pattern) => {
    const v = checkRegexPattern(pattern);
    expect(v.ok).toBe(true);
    if (!v.ok) throw new Error(`误拒：${pattern} → ${v.reason}`);
  });

  it('两闸分工互补：嵌套闸不接交替形状，交替闸不接嵌套形状', () => {
    expect(hasNestedUnboundedQuantifier('(a|aa)+')).toBe(false);
    expect(hasAmbiguousAlternation('(a+)+')).toBe(false);
  });

  it('量词紧邻判定：组后空白不构成对组的量化', () => {
    expect(hasAmbiguousAlternation('(a|aa)+')).toBe(true); // 紧邻 → 无界重复
    expect(hasAmbiguousAlternation('(a|aa) +')).toBe(false); // 空格 + '+' → 量化空格
  });

  it('有界花括号不是无界量词：{2} / {2,9} / {,3} 均算有界', () => {
    expect(isUnboundedBraceQuantifier('(a){2}', 3).unbounded).toBe(false);
    expect(isUnboundedBraceQuantifier('(a){2,9}', 3).unbounded).toBe(false);
    expect(isUnboundedBraceQuantifier('(a){,3}', 3).unbounded).toBe(false);
    expect(isUnboundedBraceQuantifier('(a){2,}', 3).unbounded).toBe(true);
  });
});

describe('regex-safety · 入口边界（长度 / 空模式）', () => {
  it('空模式被拒', () => {
    expect(checkRegexPattern('')).toEqual({ ok: false, reason: '正则模式为空' });
  });

  it('恰好 200 字符放行，201 字符被拒（上限锁在常量上）', () => {
    expect(MAX_REGEX_PATTERN_LENGTH).toBe(200);
    expect(checkRegexPattern('a'.repeat(MAX_REGEX_PATTERN_LENGTH)).ok).toBe(true);
    const over = checkRegexPattern('a'.repeat(MAX_REGEX_PATTERN_LENGTH + 1));
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.reason).toContain(String(MAX_REGEX_PATTERN_LENGTH));
  });
});

describe('regex-safety · code.search 端到端（闸必须挂在 new RegExp 之前）', () => {
  it('regex:true + 嵌套无界量词 → invalid_args（不得走执行路径）', async () => {
    const r = await codeSearchTool.handler({ pattern: '(a+)+$', regex: true }, ctx);
    expect(r.ok).toBe(false);
    expect(r.error?.kind).toBe('invalid_args');
    expect(r.summary).toContain('嵌套无界量词');
  });

  it('regex:true + 重叠分支 → invalid_args', async () => {
    const r = await codeSearchTool.handler({ pattern: '(a|aa)+', regex: true }, ctx);
    expect(r.ok).toBe(false);
    expect(r.error?.kind).toBe('invalid_args');
    expect(r.summary).toContain('重叠分支');
  });

  it('regex:true + 超长模式 → invalid_args（长度闸在工具入口生效）', async () => {
    const r = await codeSearchTool.handler({ pattern: 'a'.repeat(201), regex: true }, ctx);
    expect(r.ok).toBe(false);
    expect(r.error?.kind).toBe('invalid_args');
  });

  it('regex:false 时同一串按字面量处理（闸不该拦到字面量模式）', async () => {
    // 字面量模式只做转义，不经过 checkRegexPattern；空目录下应能正常返回 ok:true。
    const r = await codeSearchTool.handler({ pattern: '(a+)+$', regex: false, path: 'not-exist-dir' }, ctx);
    // 路径不存在是 not_found，而不是 invalid_args —— 证明确实没被正则闸拦下。
    expect(r.error?.kind).toBe('not_found');
  });
});
