// 轮 73 · 编排 + 计时打点 + 落盘。确定性流水线：intake → strategy/copy → visual → deck。
// 零网络、零模型调用、零随机数；同输入产出逐字节相同（07-timing.json 的 ms 除外）。

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildCopy, buildStrategy } from './studio.copy.js';
import { buildSlides, renderDeckHtml } from './studio.deck.js';
import { parseIntake } from './studio.intake.js';
import type { StageTiming, StudioResult } from './studio.types.js';
import { findBannedWords } from './studio.types.js';
import { buildVisualBrief, buildVisuals } from './studio.visual.js';

/** 纯计算部分：md 文本 → StudioResult（不落盘，便于测试）。 */
export function runStudio(md: string): StudioResult {
  const timing: StageTiming[] = [];
  const totalStart = performance.now();

  const t0 = performance.now();
  const intake = parseIntake(md);
  timing.push({ stage: 'intake', ms: Math.round((performance.now() - t0) * 100) / 100 });

  const t1 = performance.now();
  const strategy = buildStrategy(intake);
  const copy = buildCopy(intake, strategy);
  timing.push({ stage: 'strategy-copy', ms: Math.round((performance.now() - t1) * 100) / 100 });

  const t2 = performance.now();
  const visualBrief = buildVisualBrief(intake, strategy);
  const visuals = buildVisuals(intake, visualBrief, copy);
  timing.push({ stage: 'visual', ms: Math.round((performance.now() - t2) * 100) / 100 });

  const t3 = performance.now();
  const slides = buildSlides(intake, strategy, copy, visualBrief, visuals);
  const deckHtml = renderDeckHtml(slides, intake.title);
  timing.push({ stage: 'deck', ms: Math.round((performance.now() - t3) * 100) / 100 });

  const totalMs = Math.round((performance.now() - totalStart) * 100) / 100;
  return { intake, strategy, copy, visualBrief, visuals, slides, deckHtml, timing, totalMs };
}

/** 提取 deckHtml 的可见文本：删 style/script 整块 → 删属性值 → 删标签，只留标签间文字。 */
export function visibleTextOf(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/="[^"]*"/g, '')
    .replace(/='[^']*'/g, '')
    .replace(/<[^>]*>/g, ' ');
}

/** 禁用词闸（守护方修正口径）：只扫两处 ——
 *  1) CopyPack.modules 的 title+lines；2) deckHtml 的可见文本。
 *  intake 是输入原文回显（禁忌字段含黑名单词属输入事实），visualBrief/SVG/timing/属性值不扫。 */
export function assertClean(result: StudioResult): void {
  const copyText = result.copy.modules
    .map((m) => [m.title, ...m.lines].join('\n'))
    .join('\n');
  const texts: Array<{ name: string; text: string }> = [
    { name: '03-copy.json(modules)', text: copyText },
    { name: '06-deck.html(visible)', text: visibleTextOf(result.deckHtml) },
  ];
  for (const t of texts) {
    const hits = findBannedWords(t.text);
    if (hits.length > 0) {
      throw new Error(`禁用词命中 ${t.name}: ${hits.join('、')}`);
    }
  }
}

export interface WriteReport {
  files: Array<{ path: string; bytes: number }>;
}

/** 落盘 8 个产物文件（相对 outDir）。返回路径与字节数供 CLI 汇报。 */
export function writeArtifacts(result: StudioResult, outDir: string): WriteReport {
  assertClean(result);
  mkdirSync(outDir, { recursive: true });
  mkdirSync(join(outDir, '05-visuals'), { recursive: true });

  const json = (v: unknown): string => `${JSON.stringify(v, null, 2)}\n`;
  const items: Array<{ rel: string; content: string }> = [
    { rel: '01-intake.json', content: json(result.intake) },
    { rel: '02-strategy.json', content: json(result.strategy) },
    { rel: '03-copy.json', content: json(result.copy) },
    { rel: '04-visual-brief.json', content: json(result.visualBrief) },
    { rel: '06-deck.html', content: result.deckHtml },
    {
      rel: '07-timing.json',
      content: json({ stages: result.timing, totalMs: result.totalMs, engine: 'deterministic-template', network: false, model: false, random: false }),
    },
  ];
  for (const v of result.visuals) {
    items.push({ rel: `05-visuals/${v.name}`, content: `${v.svg}\n` });
  }

  const files: Array<{ path: string; bytes: number }> = [];
  for (const item of items) {
    const abs = join(outDir, item.rel);
    writeFileSync(abs, item.content, 'utf8');
    files.push({ path: item.rel, bytes: Buffer.byteLength(item.content, 'utf8') });
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  return { files };
}

/** 一条命令的全流程：读 md 由调用方完成，这里接文本。 */
export function runAndWrite(md: string, outDir: string): { result: StudioResult; report: WriteReport } {
  const result = runStudio(md);
  const report = writeArtifacts(result, outDir);
  return { result, report };
}