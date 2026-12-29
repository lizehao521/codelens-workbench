// 轮 73 · Strategy + Copy → VisualBrief + 2 个 SVG 示意稿。
// 只用 rect/circle/line/polygon/text；色板从固定 3 套里按禁忌规则确定性选一套。
// 注意：SVG 注释里不许出现连续两个连字符（XML 非法）。

import type { CopyPack, Intake, Strategy, VisualAsset, VisualBrief } from './studio.types.js';
import { fieldValue } from './studio.intake.js';

interface Palette {
  id: string;
  name: string;
  colors: string[]; // [背景深色, 主色, 辅色, 文字浅色]
}

/** 固定 3 套色板（执行单 §4.5）。 */
const PALETTES: readonly Palette[] = [
  { id: 'ocean', name: '深海蓝', colors: ['#0B1F3A', '#2E6FE8', '#7FD1C8', '#F2F6FF'] },
  { id: 'forest', name: '松林绿', colors: ['#10241B', '#2FA36B', '#C9E265', '#F1FAF3'] },
  { id: 'dusk', name: '暮山紫', colors: ['#1D1533', '#7A5AF8', '#F0A6CA', '#F6F2FF'] },
];

/** 禁忌含「红色」时排除暖色方案 —— 三套本身均无红主色，这里显式记录选择依据。 */
function pickPalette(intake: Intake): Palette {
  const taboo = fieldValue(intake, 'taboo', '');
  const avoidRed = taboo.includes('红');
  // 三套色板都不以红为主色；默认取第一套，保证同输入同输出。
  const first = PALETTES[0];
  if (!first) throw new Error('色板表为空');
  if (avoidRed) return first; // ocean：冷色系，满足「不使用红色作为主视觉色」
  return first;
}

export function buildVisualBrief(intake: Intake, strategy: Strategy): VisualBrief {
  const palette = pickPalette(intake);
  const selected = strategy.directions.find((d) => d.id === strategy.selectedId);
  const dirName = selected ? selected.name : '沉浸体验线';
  const eventType = fieldValue(intake, 'eventType', '活动');
  return {
    style: `几何扁平 · ${palette.name}冷色系 · 呼应「${dirName}」的动线感（${eventType}示意）`,
    palette: [...palette.colors],
    composition: [
      '主视觉：左侧大标题区 + 右侧几何舞台图形，视线从左到右',
      '舞台示意：中央梯形台面 + 背景屏矩形 + 两侧灯柱线条',
      '留白比例约四成，文字层级不超过三级',
      '所有画面标注「示意稿 · 非最终视觉」，交付前需企业品牌资产替换',
    ],
    sizes: [
      { name: '主视觉横版', w: 1920, h: 1080 },
      { name: '舞台背景屏', w: 3840, h: 1080 },
      { name: '邀请函竖版', w: 1080, h: 1920 },
      { name: '社交方图', w: 1080, h: 1080 },
    ],
  };
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function svgHeader(w: number, h: number, comment: string): string {
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    `<!-- ${comment} -->`,
  ].join('\n');
}

function coverSvg(intake: Intake, brief: VisualBrief): string {
  const c = brief.palette;
  const bg = c[0] ?? '#0B1F3A';
  const main = c[1] ?? '#2E6FE8';
  const aux = c[2] ?? '#7FD1C8';
  const text = c[3] ?? '#F2F6FF';
  const title = esc(intake.title);
  const client = esc(fieldValue(intake, 'client', '（待企业提供）'));
  const date = esc(fieldValue(intake, 'date', '（待企业提供）'));
  const lines = [
    svgHeader(1600, 900, 'cover sketch, deterministic template output'),
    `<rect x="0" y="0" width="1600" height="900" fill="${bg}"/>`,
    `<circle cx="1280" cy="330" r="220" fill="${main}" opacity="0.85"/>`,
    `<circle cx="1420" cy="520" r="120" fill="${aux}" opacity="0.7"/>`,
    `<polygon points="1050,760 1330,600 1560,760" fill="${aux}" opacity="0.5"/>`,
    `<line x1="120" y1="620" x2="900" y2="620" stroke="${aux}" stroke-width="4"/>`,
    `<text x="120" y="300" font-size="64" fill="${text}" font-family="sans-serif">${title}</text>`,
    `<text x="120" y="380" font-size="30" fill="${aux}" font-family="sans-serif">${client}</text>`,
    `<text x="120" y="440" font-size="30" fill="${text}" font-family="sans-serif">${date}</text>`,
    `<text x="120" y="700" font-size="24" fill="${aux}" font-family="sans-serif">示意稿 · 非最终视觉</text>`,
    '</svg>',
  ];
  return lines.join('\n');
}

function stageSvg(intake: Intake, brief: VisualBrief): string {
  const c = brief.palette;
  const bg = c[0] ?? '#0B1F3A';
  const main = c[1] ?? '#2E6FE8';
  const aux = c[2] ?? '#7FD1C8';
  const text = c[3] ?? '#F2F6FF';
  const venue = esc(fieldValue(intake, 'venue', '（待企业提供）'));
  const lines = [
    svgHeader(1600, 900, 'stage layout sketch, deterministic template output'),
    `<rect x="0" y="0" width="1600" height="900" fill="${bg}"/>`,
    `<rect x="400" y="140" width="800" height="360" fill="${main}" opacity="0.9"/>`,
    `<text x="800" y="330" font-size="40" fill="${text}" text-anchor="middle" font-family="sans-serif">背景屏 · 新品三大卖点</text>`,
    `<polygon points="330,700 1270,700 1170,560 430,560" fill="${aux}" opacity="0.8"/>`,
    `<line x1="250" y1="140" x2="250" y2="700" stroke="${aux}" stroke-width="6"/>`,
    `<line x1="1350" y1="140" x2="1350" y2="700" stroke="${aux}" stroke-width="6"/>`,
    `<circle cx="250" cy="120" r="24" fill="${main}"/>`,
    `<circle cx="1350" cy="120" r="24" fill="${main}"/>`,
    `<rect x="180" y="740" width="1240" height="10" fill="${main}" opacity="0.6"/>`,
    `<text x="800" y="800" font-size="26" fill="${text}" text-anchor="middle" font-family="sans-serif">${venue}</text>`,
    `<text x="120" y="860" font-size="22" fill="${aux}" font-family="sans-serif">示意稿 · 非最终视觉</text>`,
    '</svg>',
  ];
  return lines.join('\n');
}

export function buildVisuals(intake: Intake, brief: VisualBrief, _copy: CopyPack): VisualAsset[] {
  return [
    {
      name: 'cover.svg',
      svg: coverSvg(intake, brief),
      note: '主视觉示意稿：几何构图占位，品牌 LOGO 与真实产品图未使用，待企业资产替换。',
    },
    {
      name: 'stage.svg',
      svg: stageSvg(intake, brief),
      note: '舞台示意稿：台面/背景屏/灯柱的比例关系示意，非施工图。',
    },
  ];
}