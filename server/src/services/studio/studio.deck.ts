// 轮 73 · 全部产物 → 6 页 DeckSlide + 内联 CSS 的 HTML（1600×900，16:9）。
// 固定 6 页：封面 / 洞察 / 文案 / 视觉 / 排期 / 收尾。无外部字体、无外链图片、无 script。

import { fieldValue } from './studio.intake.js';
import type { CopyPack, DeckSlide, Intake, Strategy, VisualAsset, VisualBrief } from './studio.types.js';
import { MISSING_PLACEHOLDER } from './studio.types.js';

const P = MISSING_PLACEHOLDER;

export function buildSlides(
  intake: Intake,
  strategy: Strategy,
  copy: CopyPack,
  brief: VisualBrief,
  visuals: VisualAsset[],
): DeckSlide[] {
  const client = fieldValue(intake, 'client', P);
  const date = fieldValue(intake, 'date', P);
  const venue = fieldValue(intake, 'venue', P);
  const goal = fieldValue(intake, 'goal', P);
  const budget = fieldValue(intake, 'budget', P);
  const selected = strategy.directions.find((d) => d.id === strategy.selectedId);
  const cover = visuals.find((v) => v.name === 'cover.svg');
  const stage = visuals.find((v) => v.name === 'stage.svg');

  const insightLines: string[] = [`活动目标：${goal}`];
  for (const d of strategy.directions) {
    const mark = d.id === strategy.selectedId ? '（选定）' : '（备选）';
    insightLines.push(`方向 ${d.name}${mark}：${d.insight}`);
    insightLines.push(`　风险提示：${d.risk}`);
  }

  const copyLines: string[] = [];
  for (const m of copy.modules) {
    copyLines.push(`【${m.title}】`);
    for (const line of m.lines) copyLines.push(line);
  }

  const visualLines: string[] = [
    `风格：${brief.style}`,
    `色板：${brief.palette.join(' / ')}`,
    ...brief.composition,
    `尺寸清单：${brief.sizes.map((s) => `${s.name} ${s.w}×${s.h}`).join('；')}`,
  ];

  const scheduleLines: string[] = [
    `活动时间：${date}；场地：${venue}；预算档：${budget}`,
    `阶段一 · 需求确认：补齐缺失项（${intake.missingKeys.length > 0 ? intake.missingKeys.join('、') : '无'}）`,
    `阶段二 · 方案细化：按选定方向「${selected ? selected.name : P}」出执行脚本与物料清单`,
    `阶段三 · 物料制作：主视觉与舞台背景按尺寸清单出稿，企业资产到位后替换示意元素`,
    `阶段四 · 现场执行：按流程串词走场，体验区分组接待`,
    `阶段五 · 复盘归档：整理现场反馈，形成回顾材料`,
    '注：各阶段具体日期待企业确认后填入，本页为阶段划分示意。',
  ];

  const closingLines: string[] = [
    '本提案由确定性模板引擎生成：零网络、零模型调用、零随机数。',
    '所有文案仅由需求文档字段与固定模板拼出；缺失信息以占位符标注。',
    '视觉为 SVG 示意稿，非最终视觉；客户为演示占位，非真实客户。',
    '事实备注：',
    ...copy.factNotes.map((n) => `· ${n}`),
  ];

  return [
    { kind: 'cover', title: intake.title, lines: [client, `${date} · ${venue}`, '演示占位 · 非真实客户'], asset: cover ? cover.svg : null },
    { kind: 'insight', title: '洞察与创意方向', lines: insightLines, asset: null },
    { kind: 'copy', title: '文案包（4 模块）', lines: copyLines, asset: null },
    { kind: 'visual', title: '视觉方向与示意稿', lines: visualLines, asset: stage ? stage.svg : null },
    { kind: 'schedule', title: '排期与执行阶段', lines: scheduleLines, asset: null },
    { kind: 'closing', title: '边界说明与事实备注', lines: closingLines, asset: null },
  ];
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** SVG 资产内联进 HTML：去掉 xml 声明性内容不需要，svg 字符串本身可直接内联。 */
function inlineAsset(svg: string): string {
  return `<div class="asset">${svg}</div>`;
}

const CSS = `
* { margin: 0; padding: 0; box-sizing: border-box; }
body { background: #11141c; font-family: "Microsoft YaHei", "PingFang SC", sans-serif; }
.slide { width: 1600px; height: 900px; margin: 24px auto; background: #0B1F3A; color: #F2F6FF;
  padding: 72px 88px; position: relative; overflow: hidden; page-break-after: always;
  display: flex; flex-direction: column; justify-content: center; }
.slide h1 { font-size: 56px; margin-bottom: 28px; color: #7FD1C8; }
.slide h2 { font-size: 44px; margin-bottom: 24px; color: #7FD1C8; border-left: 10px solid #2E6FE8; padding-left: 20px; }
.slide p, .slide li { font-size: 24px; line-height: 1.65; }
.slide ul { list-style: none; }
.slide li { margin-bottom: 8px; }
.slide .foot { position: absolute; bottom: 28px; left: 88px; right: 88px; display: flex;
  justify-content: space-between; font-size: 18px; color: #7FD1C8; opacity: 0.85; }
.slide.cover { display: flex; flex-direction: column; justify-content: center; }
.slide.cover h1 { font-size: 72px; color: #F2F6FF; }
.slide.cover p { font-size: 30px; margin-top: 12px; }
.asset { position: absolute; right: 60px; top: 120px; width: 620px; }
.asset svg { width: 620px; height: auto; border: 1px solid #2E6FE8; }
.slide.visual ul, .slide.copy ul { max-width: 860px; }
.slide.copy li { font-size: 20px; line-height: 1.5; margin-bottom: 4px; }
.slide.copy li.mod { color: #7FD1C8; font-weight: bold; margin-top: 10px; font-size: 22px; }
.badge { display: inline-block; background: #2E6FE8; color: #F2F6FF; font-size: 20px;
  padding: 6px 16px; border-radius: 4px; margin-bottom: 20px; }
@media print {
  body { background: #fff; }
  .slide { margin: 0; box-shadow: none; }
  @page { size: 1600px 900px; margin: 0; }
}
`;

export function renderDeckHtml(slides: DeckSlide[], title: string): string {
  const parts: string[] = [
    '<!DOCTYPE html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    `<title>${esc(title)} · 演示提案</title>`,
    `<style>${CSS}</style>`,
    '</head>',
    '<body>',
  ];
  let page = 0;
  for (const s of slides) {
    page += 1;
    const isCover = s.kind === 'cover';
    parts.push(`<section class="slide ${esc(s.kind)}">`);
    if (isCover) {
      parts.push('<span class="badge">确定性模板引擎 · 演示占位</span>');
      parts.push(`<h1>${esc(s.title)}</h1>`);
      for (const line of s.lines) parts.push(`<p>${esc(line)}</p>`);
    } else {
      parts.push(`<h2>${esc(s.title)}</h2>`);
      parts.push('<ul>');
      for (const line of s.lines) {
        const cls = line.startsWith('【') ? ' class="mod"' : '';
        parts.push(`<li${cls}>${esc(line)}</li>`);
      }
      parts.push('</ul>');
    }
    if (s.asset) parts.push(inlineAsset(s.asset));
    parts.push(`<div class="foot"><span>示意稿 · 非最终视觉 · 非真实客户</span><span>${page} / ${slides.length}</span></div>`);
    parts.push('</section>');
  }
  parts.push('</body>', '</html>');
  return parts.join('\n');
}