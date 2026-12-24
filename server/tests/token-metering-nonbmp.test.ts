/**
 * 判据 · token 计量对非 BMP 字符（SIP 扩展区汉字 / 代理对边界）（R31-C3 · 增强）。
 *
 * 诊断（轮 31 · 静态）：
 *   1. `estimateTextTokens` 的 CJK 区段只覆盖 BMP（≤0x9FFF/0xAC00–0xD7FF/F900–FAFF/FF00–FFEF），
 *      CJK 扩展 B–G（U+20000 起）不在其中 → 被算成 Latin：2 码元/4 ≈ 0.5 token/字，
 *      而实际 ≈ 1 token/字 → 上下文占用（压缩触发）与裁剪预算被低估 4×；
 *   2. `clipToTokenBudget` 的二分按 UTF-16 码元切，可能落在代理对中间 → 返回串以
 *      孤立高代理收尾（无效 UTF-16）。
 *
 * 本文件钉住：扩展区汉字按 1 token/字；BMP / Latin 口径不变；裁剪切点不产生孤立代理。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/token-metering-nonbmp.test.ts
 */
import { describe, expect, it } from 'vitest';
import { estimateTextTokens } from '../src/services/agent/token-estimator.js';
import { clipToTokenBudget } from '../src/services/tools/executor.service.js';

describe('R31-C3 · estimateTextTokens：非 BMP 汉字按 1 token/字', () => {
  it('CJK 扩展 B（U+20000 起）不再按 Latin 计价（修复前 2 字=1 token）', () => {
    expect(estimateTextTokens('𠀀𠀁')).toBe(2);
    expect(estimateTextTokens('𠀀')).toBe(1);
  });

  it('BMP 口径不变：CJK 1 token/字、Latin 4 字符/token、混合按和取整', () => {
    expect(estimateTextTokens('中文')).toBe(2);
    expect(estimateTextTokens('abcde')).toBe(2);
    expect(estimateTextTokens('中a')).toBe(2); // 1 + ceil(1/4)
    expect(estimateTextTokens('')).toBe(0);
  });

  it('非 CJK 的增补平面字符（emoji）仍按码元 Latin 计价（不改既有权重）', () => {
    expect(estimateTextTokens('😀')).toBe(1); // 2 码元 ÷ 4 → ceil = 1
    expect(estimateTextTokens('😀😀😀😀')).toBe(2);
  });
});

describe('R31-C3 · clipToTokenBudget：切点不落在代理对中间', () => {
  it("'a𠀀a' 预算 1 → 返回 'a'（修复前是 'a' + 孤立高代理）", () => {
    const clipped = clipToTokenBudget('a𠀀a', 1);
    expect(clipped).toBe('a');
    const last = clipped.charCodeAt(clipped.length - 1);
    expect(last >= 0xd800 && last <= 0xdbff).toBe(false); // 无孤立高代理
  });

  it('纯扩展区文本：裁剪后仍是完整字符（偶数码元）且不超预算', () => {
    const clipped = clipToTokenBudget('𠀀'.repeat(100), 10);
    expect(clipped.length).toBeGreaterThan(0);
    expect(clipped.length % 2).toBe(0); // 全是完整代理对
    expect(estimateTextTokens(clipped)).toBeLessThanOrEqual(10);
  });
});
