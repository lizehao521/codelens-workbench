/**
 * DEBATE-C5 · 技能注入预算口径 CJK（轮 43 剩余风险辩论 R43-B2 · 轮 44 执行）
 *
 * 诊断（轮 43 探针实测）：
 *   `skillResourceDescriptors`（orchestration-gate.ts:58）用 `Math.ceil(content.length / 4)` 粗估 token，
 *   而全库计量口径 `estimateTextTokens`（token-estimator.ts）对 CJK 按 **1 token/字**。
 *   两口径不一致 → 中文技能被低估 3.1–3.95×（内置 5 条 218 vs 672；长中文 1109 vs 4381）
 *   → `assembleResources(descriptors, 8000)` 的注入预算闸按假 token 放行。
 *
 * 本判据（3 例）：
 *   ① 中文下界：纯中文技能 tokens = 字数值（estimateTextTokens 口径；不再是 len/4）；
 *   ② ASCII 保持 ~len/4 量级（CJK 口径不误伤英文）；
 *   ③ assembleResources(…, 8000) 按真 token 裁剪 + dropped 显式（旧口径下 3 条全放行 = 假绿）。
 *
 * 兼容：protected `governance-orchestration.test.ts:182` 只断言 `tokens >= 1`（不红）。
 */
import { describe, expect, it } from 'vitest';
import { assembleResources, skillResourceDescriptors } from '../src/services/governance/orchestration-gate.js';
import { estimateTextTokens } from '../src/services/agent/token-estimator.js';

describe('DEBATE-C5 · 技能注入预算口径 CJK', () => {
  it('① 中文下界：CJK 长文本 tokens = 字数值（不再 len/4 低估）', () => {
    const zh = '技'.repeat(4000);
    const [d] = skillResourceDescriptors([{ name: 'zh-skill', description: zh, steps: [] }]);
    expect(d).toBeTruthy();
    expect(d!.tokens).toBe(estimateTextTokens(d!.content));
    // 下界：content 至少含 4000 个 CJK 字 → 真 token 口径 ≥ 4000
    expect(d!.tokens).toBeGreaterThanOrEqual(4000);
    // 旧口径（len/4）会低估 ~4×：真 token 口径必须显著高于 len/4
    expect(d!.tokens).toBeGreaterThan(Math.ceil(d!.content.length / 4) * 2);
  });

  it('② ASCII 技能保持 ~len/4 量级（CJK 口径不误伤英文）', () => {
    const ascii = 'a'.repeat(400);
    const [d] = skillResourceDescriptors([{ name: 'ascii-skill', description: ascii, steps: [] }]);
    expect(d).toBeTruthy();
    expect(d!.tokens).toBe(estimateTextTokens(d!.content));
    expect(d!.tokens).toBeLessThanOrEqual(Math.ceil(d!.content.length / 4) + 1);
    expect(d!.tokens).toBeGreaterThanOrEqual(Math.floor(d!.content.length / 4));
  });

  it('③ assembleResources(…, 8000) 按真 token 裁剪：第 3 条中文技能进 dropped（显式记录）', () => {
    // 每条 = 3000 CJK 字 → 真 token ≈ 3001；两条 6002 ≤ 8000，第三条 9003 > 8000 → dropped
    // （旧口径每条 ≈751 → 三条 2253 全放行 = 预算闸假绿）
    const descs = skillResourceDescriptors(
      ['a', 'b', 'c'].map((name) => ({ name, description: '技'.repeat(3000), steps: [] })),
    );
    const bundle = assembleResources(descs, 8000);
    expect(bundle.skills.map((s) => s.path)).toEqual(['skill:a', 'skill:b']);
    expect(bundle.dropped.map((s) => s.path)).toEqual(['skill:c']);
    expect(bundle.totalTokens).toBeLessThanOrEqual(8000);
    expect(bundle.totalTokens).toBeGreaterThan(6000);
  });
});
