/**
 * B-1 · 手册结构完整性校验（纯函数、无副作用）。
 *
 * 四块各自达标判据（按块内特征串命中数 / bullet 条数，不是「行数 > 0」软判据）：
 *   - §0.5 三问：命中标「谁用 / 用多少 / 不用会怎样」≥2 个；
 *   - §13.1 三指标：命中标「主动自用频次 / 维护成本 / 外部使用方」≥2 个；
 *   - 五道硬闸：抽取到 ≥3 条 bullet；
 *   - 变更单字段清单：抽取到 ≥5 条字段。
 * 抽取器与摘要构建共用同一套规则，避免校验口径和注入口径错位。
 */

/** §0.5 三问特征串（表格行内加粗）。 */
const SEC05_FEATURES = ['谁用', '用多少', '不用会怎样'] as const;
/** §13.1 三指标特征串（表格行内加粗）。 */
const SEC131_FEATURES = ['主动自用频次', '维护成本', '外部使用方'] as const;
/** 硬闸最少 bullet 条数。 */
const GATE_MIN = 3;
/** 变更单字段清单最少条数。 */
const TICKET_MIN = 5;

export const SECTION_KEYS = ['sec05', 'sec131', 'gates', 'ticket'] as const;
export type SectionKey = (typeof SECTION_KEYS)[number];

export interface SectionHealth {
  /** 未达标块名（缺哪块列哪块）；空数组 = 四块全达标。 */
  missing: SectionKey[];
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 取首个匹配标题到下一个标题 / 分隔线之间的行。 */
export function extractBlock(lines: string[], headingRe: RegExp): string[] {
  const start = lines.findIndex((l) => headingRe.test(l));
  if (start < 0) return [];
  const out: string[] = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    const l = lines[i];
    if (l === undefined) break;
    if (/^##\s/.test(l) || /^###\s/.test(l) || /^---\s*$/.test(l)) break;
    out.push(l);
  }
  return out;
}

/** §0 开工速查里的五道硬闸 bullets。 */
export function extractGates(lines: string[]): string[] {
  const idx = lines.findIndex((l) => /^\*\*五道硬闸/.test(l));
  if (idx < 0) return [];
  const out: string[] = [];
  for (let i = idx + 1; i < lines.length; i += 1) {
    const l = lines[i];
    if (l === undefined) break;
    if (/^##\s/.test(l) || l.startsWith('**预算**') || l.startsWith('**口径**')) break;
    if (/^-\s/.test(l)) out.push(l.replace(/^-\s*/, ''));
    else if (out.length > 0 && l.trim() === '') break;
  }
  return out;
}

/** §3 变更单代码围栏里的字段清单（只取第一个围栏，不串到 §10 模板）。 */
export function extractTicket(lines: string[]): string[] {
  const idx = lines.findIndex((l) => l.includes('变更单（唯一工作单元）'));
  if (idx < 0) return [];
  const out: string[] = [];
  let inFence = false;
  for (let i = idx; i < lines.length; i += 1) {
    const l = lines[i];
    if (l === undefined) break;
    if (l.trim() === '```') {
      if (inFence) break; // 第一个围栏结束即停
      inFence = true;
      continue;
    }
    if (inFence && /^-\s/.test(l)) out.push(l.replace(/^-\s*/, ''));
  }
  return out;
}

/**
 * 占位词表：只写这些字的格子等于没写（R13 · D2-H1：假粗体行 + 正文全 `（略）` 曾能让四块全绿）。
 * 登记式扩充，不自动学习。
 */
const PLACEHOLDER_CELLS = ['略', '略。', '待定', '待补', '待填', 'tbd', '无', '—', '-', '……'];

/** 去掉 markdown / 全半角标点与空白后的实质字符数；纯占位词判空。 */
function substantive(text: string, min: number): boolean {
  const t = String(text ?? '')
    .replace(/[\s|>*`（）()【】[\]：:，,。；;、]/g, '')
    .replace(/\.{2,}/g, '');
  if (t.length < min) return false;
  return !PLACEHOLDER_CELLS.map((p) => p.replace(/[（）()\s。]/g, '')).includes(t);
}

/** 表格行第 2 列（描述列）纯文本；取不到返回空串。 */
function descCell(line: string): string {
  const cells = line.split('|');
  return cells.length >= 3 ? String(cells[2] ?? '').trim() : '';
}

/** 表格行内加粗特征串命中数（与摘要抽取同一口径：`| **特征** ...`，且描述列必须有实质内容）。 */
function boldFeatureHits(block: string[], features: readonly string[]): number {
  return features.filter((f) =>
    block.some((l) => new RegExp(`^\\|\\s*\\*\\*${escapeRe(f)}\\*\\*`).test(l) && substantive(descCell(l), 4)),
  ).length;
}

/** 四块达标体检；返回未达标块名列表，空 = 结构完整。 */
export function checkSections(lines: string[]): SectionHealth {
  const missing: SectionKey[] = [];
  const sec05 = extractBlock(lines, /^##\s+0\.5\b/);
  const sec131 = extractBlock(lines, /^###\s+§?13\.1\b/);
  if (boldFeatureHits(sec05, SEC05_FEATURES) < 2) missing.push('sec05');
  if (boldFeatureHits(sec131, SEC131_FEATURES) < 2) missing.push('sec131');
  if (extractGates(lines).filter((g) => substantive(g, 6)).length < GATE_MIN) missing.push('gates');
  if (extractTicket(lines).filter((t) => substantive(t, 4)).length < TICKET_MIN) missing.push('ticket');
  return { missing };
}
