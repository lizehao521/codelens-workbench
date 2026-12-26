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
 * 结构式实质判据（R13-复评 · C5 同批）：**不再靠占位词表**。
 *
 * 旧法（登记式词表）的洞：`（略）` 被登记了，于是"按规程执行即可""按规矩办"这种 ≥4 字的
 * 空洞套话照样过 —— 词表永远追不上人写的套话。改成两条与语义无关的结构判据：
 *   ① 锚点：表格描述格里必须出现**具体锚点**（数字 / 比较符 / 反引号代码 / ASCII 标识符 /
 *      「」『』直引的具体词）——"具体到什么程度"可机检，套话没有锚点；
 *   ② 去重：同一段内 multi-bullet 不许用**同一句话**凑条数（5 条同义句只算 1 条）。
 * 判据不认"本手册用词"，换成任何一份手册同样成立。
 */
const ANCHOR_RE = /\d|[≤≥<>]|`[^`]+`|[A-Za-z]{2,}|「[^」]{2,}」|『[^』]{2,}』/;

/** 归一化（去标点空白）用于去重与长度判定。 */
function normalize(text: string): string {
  return String(text ?? '')
    .replace(/[\s|>*`（）()【】[\]：:，,。；;、]/g, '')
    .replace(/\.{2,}/g, '');
}

/**
 * 实质内容判定。`anchor=true` 用于表格描述格（须带具体锚点）；
 * 用于 bullet 清单时只查长度 + 去重（字段清单本身是结构化文本，无需锚点）。
 */
function substantive(text: string, min: number, anchor = false): boolean {
  const raw = String(text ?? '');
  if (normalize(raw).length < min) return false;
  if (!anchor) return true;
  return ANCHOR_RE.test(raw);
}

/** 同段内 distinct 计数（同一句重复出现只算一次，堵"复制粘贴凑条数"）。 */
function distinctCount(items: string[], min: number, anchor = false): number {
  const seen = new Set<string>();
  for (const it of items) {
    if (substantive(it, min, anchor)) seen.add(normalize(it));
  }
  return seen.size;
}

/** 表格行第 2 列（描述列）纯文本；取不到返回空串。 */
function descCell(line: string): string {
  const cells = line.split('|');
  return cells.length >= 3 ? String(cells[2] ?? '').trim() : '';
}

/** 表格行内加粗特征串命中数（与摘要抽取同一口径：`| **特征** ...`，且描述列必须有实质内容）。 */
function boldFeatureHits(block: string[], features: readonly string[]): number {
  return features.filter((f) =>
    block.some((l) => new RegExp(`^\\|\\s*\\*\\*${escapeRe(f)}\\*\\*`).test(l) && substantive(descCell(l), 4, true)),
  ).length;
}

/** 四块达标体检；返回未达标块名列表，空 = 结构完整。 */
export function checkSections(lines: string[]): SectionHealth {
  const missing: SectionKey[] = [];
  const sec05 = extractBlock(lines, /^##\s+0\.5\b/);
  const sec131 = extractBlock(lines, /^###\s+§?13\.1\b/);
  if (boldFeatureHits(sec05, SEC05_FEATURES) < 2) missing.push('sec05');
  if (boldFeatureHits(sec131, SEC131_FEATURES) < 2) missing.push('sec131');
  if (distinctCount(extractGates(lines), 6) < GATE_MIN) missing.push('gates');
  if (distinctCount(extractTicket(lines), 4) < TICKET_MIN) missing.push('ticket');
  return { missing };
}
