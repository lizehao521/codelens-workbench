// 轮 73 · studio 流水线测试：happy path 全链 + 缺失字段降级 + 确定性 + 禁用词口径。

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import { runStudio, runAndWrite, visibleTextOf, assertClean } from '../../src/services/studio/studio.pipeline.js';
import { findBannedWords } from '../../src/services/studio/studio.types.js';

const BRIEF = [
  '# 需求文档 · 新品发布体验会',
  '',
  '- 客户：某消费电子品牌（演示占位，非真实客户）',
  '- 活动类型：新品发布体验会',
  '- 目标：让 300 位渠道伙伴与媒体了解新品三大卖点',
  '- 预算档：中档',
  '- 时间：2027 年 3 月',
  '- 场地：城市会展中心 B1 展厅',
  '- 禁忌：不使用红色作为主视觉色；不做销量类承诺',
  '- 缺失项：品牌视觉资产、往届案例',
].join('\n');

const tmpDirs: string[] = [];
function freshOut(): string {
  const d = mkdtempSync(join(tmpdir(), 'studio-test-'));
  tmpDirs.push(d);
  return d;
}
afterAll(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

describe('studio pipeline · happy path', () => {
  it('intake 识别 8 个标准字段 + 2 个缺失派生字段，missingKeys 含两项', () => {
    const r = runStudio(BRIEF);
    expect(r.intake.title).toBe('需求文档 · 新品发布体验会');
    expect(r.intake.fields.length).toBe(10);
    expect(r.intake.missingKeys).toEqual(['brandAssets', 'pastCases']);
    const taboo = r.intake.fields.find((f) => f.key === 'taboo');
    expect(taboo?.value).toContain('不做销量类承诺'); // 输入事实原样保留
  });

  it('策略 3 方向且 selectedId 指向其一；文案 4 模块', () => {
    const r = runStudio(BRIEF);
    expect(r.strategy.directions.length).toBe(3);
    expect(r.strategy.directions.some((d) => d.id === r.strategy.selectedId)).toBe(true);
    expect(r.copy.modules.map((m) => m.id)).toEqual(['theme', 'invite', 'agenda', 'social']);
    expect(r.copy.factNotes.some((n) => n.includes('品牌视觉资产'))).toBe(true);
    expect(r.copy.factNotes.some((n) => n.includes('往届案例'))).toBe(true);
  });

  it('6 页幻灯片：封面/洞察/文案/视觉/排期/收尾；deck 无 script/外链', () => {
    const r = runStudio(BRIEF);
    expect(r.slides.map((s) => s.kind)).toEqual(['cover', 'insight', 'copy', 'visual', 'schedule', 'closing']);
    expect(r.deckHtml).not.toContain('<script');
    // 外链检查：只禁 src/href 引用与 css url()；SVG 的 xmlns 命名空间声明不是网络请求。
    expect(r.deckHtml).not.toMatch(/(?:src|href)\s*=\s*["']https?:/i);
    expect(r.deckHtml).not.toContain('url(http');
    expect(r.deckHtml).toContain('@media print');
    expect(r.deckHtml).toContain('示意稿 · 非最终视觉');
  });

  it('SVG 只用允许的元素，含示意稿标注，注释无连续两个连字符', () => {
    const r = runStudio(BRIEF);
    expect(r.visuals.map((v) => v.name)).toEqual(['cover.svg', 'stage.svg']);
    for (const v of r.visuals) {
      expect(v.svg).toContain('示意稿 · 非最终视觉');
      const tags = [...v.svg.matchAll(/<([a-zA-Z]+)/g)].map((m) => m[1]);
      for (const t of tags) expect(['svg', 'rect', 'circle', 'line', 'polygon', 'text']).toContain(t);
      for (const c of v.svg.matchAll(/<!--([\s\S]*?)-->/g)) {
        expect(c[1]).not.toContain('--');
      }
    }
  });

  it('落盘 8 个产物文件，字节数与报告一致', () => {
    const out = freshOut();
    const { report } = runAndWrite(BRIEF, out);
    expect(report.files.length).toBe(8);
    const names = report.files.map((f) => f.path).sort();
    expect(names).toEqual([
      '01-intake.json', '02-strategy.json', '03-copy.json', '04-visual-brief.json',
      '05-visuals/cover.svg', '05-visuals/stage.svg', '06-deck.html', '07-timing.json',
    ]);
    for (const f of report.files) {
      const buf = readFileSync(join(out, f.path));
      expect(buf.byteLength).toBe(f.bytes);
    }
  });
});

describe('studio pipeline · 禁用词精确口径', () => {
  it('copy modules 与 deck 可见文本黑名单 0 命中；intake 原文回显不算违规', () => {
    const r = runStudio(BRIEF);
    const copyText = r.copy.modules.map((m) => [m.title, ...m.lines].join('\n')).join('\n');
    expect(findBannedWords(copyText)).toEqual([]);
    expect(findBannedWords(visibleTextOf(r.deckHtml))).toEqual([]);
    expect(() => assertClean(r)).not.toThrow();
    // 输入禁忌原文必须仍在 intake 里
    expect(JSON.stringify(r.intake)).toContain('不做销量类承诺');
  });

  it('visibleTextOf 剔除 style 块与属性值（CSS 的宽度百分比不误伤）', () => {
    const html = '<style>.x{width:100%}</style><p data-a="保证">正文</p>';
    const text = visibleTextOf(html);
    expect(text).toContain('正文');
    expect(text).not.toContain('100%');
    expect(text).not.toContain('保证');
  });
});

describe('studio pipeline · 确定性', () => {
  it('同输入两次运行：除 timing 外全部产物逐字节相同', () => {
    const a = runStudio(BRIEF);
    const b = runStudio(BRIEF);
    expect(JSON.stringify(a.intake)).toBe(JSON.stringify(b.intake));
    expect(JSON.stringify(a.strategy)).toBe(JSON.stringify(b.strategy));
    expect(JSON.stringify(a.copy)).toBe(JSON.stringify(b.copy));
    expect(JSON.stringify(a.visualBrief)).toBe(JSON.stringify(b.visualBrief));
    expect(a.deckHtml).toBe(b.deckHtml);
    for (let i = 0; i < a.visuals.length; i += 1) {
      expect(a.visuals[i]?.svg).toBe(b.visuals[i]?.svg);
    }
  });
});

describe('studio pipeline · 缺失字段降级', () => {
  it('几乎空白的输入也能跑通：占位符进文案，factNotes 逐项记录', () => {
    const sparse = '# 需求文档 · 极简\n\n- 活动类型：内部沟通会\n';
    const r = runStudio(sparse);
    expect(r.intake.missingKeys.length).toBeGreaterThanOrEqual(7);
    const allCopy = r.copy.modules.map((m) => m.lines.join('\n')).join('\n');
    expect(allCopy).toContain('（待企业提供）');
    expect(r.copy.factNotes.some((n) => n.includes('客户'))).toBe(true);
    expect(r.slides.length).toBe(6);
    expect(() => assertClean(r)).not.toThrow();
    const out = freshOut();
    const { report } = runAndWrite(sparse, out);
    expect(report.files.length).toBe(8);
  });
});