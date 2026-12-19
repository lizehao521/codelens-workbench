/**
 * 知识库正文组装（buildKnowledgeBody）纯函数契约。
 *
 * 被钉死的不变量：
 *   1. **有摘要时固定「摘要：…｜经验：…」顺序**，摘要在前、经验在后；
 *   2. **无摘要时逐字符回落 lessons.join('；')**（与旧 writer 行为零回归）；
 *   3. **坏 JSON 当无摘要**，不抛错（与 summaryWatermark 降级口径一致）；
 *   4. **maxLen 是硬上限**：超长一律 slice 截断；
 *   5. **摘要与经验皆空 → 返回 ''**，不产生空条目。
 *
 * 突变点（任一处改回去，对应用例立刻变红）：
 *  - 去掉 `摘要：` 前缀或调换「｜」两侧顺序 ⇒ B1 变红；
 *  - 无摘要分支改成别的拼接 ⇒ B2 变红；
 *  - 把 JSON.parse 的 catch 改成 rethrow ⇒ B3 变红；
 *  - 去掉 slice(0, maxLen) ⇒ B4 变红；
 *  - 空 lessons 时返回占位串而非 '' ⇒ B5 变红。
 */

import { describe, expect, it } from 'vitest';
import { buildKnowledgeBody } from '../src/services/agent/agent-lesson-deposit.js';

describe('buildKnowledgeBody', () => {
  it('B1 有摘要 + 经验：先摘要后经验，含「摘要：」与「经验：」', () => {
    const summaryJson = JSON.stringify({ at: 1_700_000_000_000, text: '用户要求修一个 TypeScript 类型错误', watermark: 12 });
    const body = buildKnowledgeBody(summaryJson, ['先跑 typecheck 再动手', '改动后重跑相关测试']);
    expect(body.startsWith('摘要：用户要求修一个 TypeScript 类型错误｜经验：')).toBe(true);
    expect(body).toContain('摘要：用户要求修一个 TypeScript 类型错误');
    expect(body).toContain('经验：先跑 typecheck 再动手；改动后重跑相关测试');
    // 顺序固定：摘要段必须出现在经验段之前。
    expect(body.indexOf('摘要：')).toBeLessThan(body.indexOf('经验：'));
    expect(body.indexOf('用户要求')).toBeLessThan(body.indexOf('先跑 typecheck'));
  });

  it('B2 无摘要（null）：与旧 writer 逐字符一致', () => {
    const lessons = ['先跑 typecheck 再动手', '改动后重跑相关测试'];
    expect(buildKnowledgeBody(null, lessons)).toBe(lessons.join('；'));
    expect(buildKnowledgeBody(null, lessons)).toBe('先跑 typecheck 再动手；改动后重跑相关测试');
    // 旧路径不会出现摘要前缀。
    expect(buildKnowledgeBody(null, lessons)).not.toContain('摘要：');
  });

  it('B3 坏 JSON 字符串：当无摘要处理，不抛错', () => {
    const lessons = ['坏摘要也要能落盘'];
    expect(() => buildKnowledgeBody('{oops', lessons)).not.toThrow();
    expect(buildKnowledgeBody('{oops', lessons)).toBe(lessons.join('；'));
    // text 字段不是字符串（如数字）同样视为无摘要。
    expect(buildKnowledgeBody(JSON.stringify({ at: 1, text: 42, watermark: 3 }), lessons)).toBe(lessons.join('；'));
    expect(buildKnowledgeBody(JSON.stringify({ at: 1, watermark: 3 }), lessons)).toBe(lessons.join('；'));
  });

  it('B4 超长（300 字摘要 + 200 字经验）：长度 === maxLen 且被截断', () => {
    const longSummary = '概'.repeat(300);
    const longLessons = ['经'.repeat(200)];
    const body = buildKnowledgeBody(JSON.stringify({ at: 1, text: longSummary, watermark: 3 }), longLessons);
    expect(body.length).toBe(400);
    expect(body.startsWith('摘要：')).toBe(true);
    // 截断是硬上限：结果必须恰好是未截断串的前 400 字（经验正文尾部被让位截掉）。
    const full = `摘要：${longSummary}｜经验：${longLessons.join('；')}`;
    expect(body).toBe(full.slice(0, 400));
    expect(full.length).toBeGreaterThan(400);
    // 自定义 maxLen 同样是硬上限。
    const tiny = buildKnowledgeBody(JSON.stringify({ at: 1, text: longSummary, watermark: 3 }), longLessons, 50);
    expect(tiny.length).toBe(50);
    expect(tiny).toBe(body.slice(0, 50));
  });

  it('B5 空 lessons + 无摘要：返回空串，不产生空条目', () => {
    expect(buildKnowledgeBody(null, [])).toBe('');
    expect(buildKnowledgeBody('{oops', [])).toBe('');
    expect(buildKnowledgeBody(JSON.stringify({ at: 1, text: '只有摘要', watermark: 3 }), [])).toBe('摘要：只有摘要｜经验：');
  });
});
