/**
 * 片4 召回查询改写：把「整条用户消息」变成一组可检索的关键词，并提供候选合并。
 *
 * 为什么独立成模块（纯函数契约）：
 * - 原实现直接把整句消息交给 `LIKE '%q%'`，真实自然语言消息几乎必然零命中（D-10）。
 * - 本模块不读 env / 不碰 IO / 不抛业务异常，所有阈值由调用方显式传入，便于 L3 穷举。
 * - `%` 与 `\` 被当作硬分隔符，因此关键词模式结构上不可能产出 LIKE 通配符（AC-R12 第一层）；
 *   `_` 属于结构符（snake_case 保真），仍由既有 `session.repository.ts` 的转义覆盖（第二层）。
 */

/** 查询模式：只影响「检索词如何构造」，不影响条数上限、设备隔离与报告形状。 */
export type RecallQueryMode = 'raw' | 'keywords';

/** 检索词（已过停用词/长度阈值；长度按 Unicode 码点计）。 */
export interface RecallKeyword {
  /** 长度 ∈ [2,32] 码点，非纯空白。 */
  text: string;
  /** 消息内首次出现序（0 基），用于确定性输出。 */
  order: number;
  /** 标识符（含 - _ . / :）原样保留 / 普通词。 */
  origin: 'word' | 'identifier';
}

/** 丢弃原因（仅诊断与 span 计数，禁止写入 prompt / report / 日志正文）。 */
export type RecallDropReason = 'too_short' | 'stopword' | 'duplicate' | 'over_limit' | 'empty';

/** 被丢弃 token 的诊断记录。 */
export interface RecallDropped {
  raw: string;
  reason: RecallDropReason;
}

/** 调用方传入的查询上下文（run 级短生命周期，不持久化）。 */
export interface RecallQuery {
  /** 用户消息全文；仅在本组件内部使用，不得进入 prompt/report/日志。 */
  message: string;
  mode: RecallQueryMode;
  /** 关键词数上限（1~10，由配置注入；raw 模式忽略）。 */
  maxKeywords: number;
}

/** 抽取结果：模式、关键词、丢弃诊断。 */
export interface PreparedRecallQuery {
  mode: RecallQueryMode;
  keywords: RecallKeyword[];
  dropped: RecallDropped[];
}

/** 合并前的候选命中（同 sessionId 可重复；合并后唯一）。 */
export interface RecallCandidate {
  sessionId: string;
  /** 命中的不同关键词个数，≥1；只参与排序与 span 计数。 */
  matchedKeywords: number;
  source: 'summary' | 'message';
  updatedAt: number;
  snippet: string;
  title: string;
  project: string;
}

/**
 * 停用词表（DD-1：模块内常量、可被单测枚举，零 IO）。
 * 匹配前对 token 做小写归一，但输出保留原文大小写（便于审计；仅计数进 span）。
 */
export const STOPWORDS: ReadonlySet<string> = new Set([
  // 英文虚词 / 泛问词
  'how', 'did', 'do', 'does', 'we', 'you', 'i', 'my', 'me', 'our', 'us', 'your', 'this', 'that',
  'these', 'those', 'last', 'time', 'please', 'what', 'why', 'when', 'where', 'which', 'who',
  'handle', 'again', 'today', 'now', 'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been',
  'to', 'of', 'in', 'on', 'for', 'with', 'at', 'by', 'it', 'and', 'or', 'not', 'can', 'could',
  'would', 'should', 'will', 'have', 'has', 'had', 'there', 'here', 'then', 'than', 'so', 'if',
  'but', 'about', 'from', 'as', 'all', 'any', 'some', 'hi', 'hello',
  // 中文虚词 / 泛问词
  '怎么', '如何', '我们', '你们', '上次', '之前', '处理', '一下', '帮我', '我', '你', '他', '她',
  '的', '了', '吗', '呢', '请', '请问', '这个', '那个', '什么', '为什么', '哪些', '多少', '现在',
  '然后', '还是', '可以', '是否', '以及', '还有', '一个', '怎样',
]);

/** 单词长度下限 / 上限（码点）。 */
const MIN_LEN = 2;
const MAX_LEN = 32;

/** 结构符：参与标识符判定，不切分（`%`/`\` 不在此列，属硬分隔符）。 */
const STRUCTURAL_CHARS = '-_./:';

/** ASCII 硬分隔符：标点与运算符，但不含结构符 `- _ . / :`。 */
const HARD_ASCII = new Set([',', ';', '!', '?', '(', ')', '[', ']', '{', '}', '<', '>',
  '"', "'", '`', '~', '@', '#', '$', '%', '^', '&', '*', '+', '=', '|', '\\']);

/** 中文/全角标点：一律视为分隔。 */
const HARD_CJK = new Set([...'，。、；：？！“”‘’（）《》【】…—～·〈〉「」『』']);

/** 是否硬分隔符（空白、中文标点、ASCII 标点/运算符）。 */
function isHardSeparator(ch: string): boolean {
  if (/\s/.test(ch)) return true; // 含 \u3000 全角空格
  return HARD_ASCII.has(ch) || HARD_CJK.has(ch);
}

/** 阶段 1：按硬分隔符切分为候选段（结构符保留在段内）。 */
function splitRuns(message: string): string[] {
  const runs: string[] = [];
  let cur = '';
  for (const ch of message) {
    if (isHardSeparator(ch)) {
      if (cur) runs.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur) runs.push(cur);
  return runs;
}

/** 阶段 2a：去掉段首尾的 `.` `/` `:`（句末句号、路径尾斜杠），保留段内出现。 */
function trimEdges(run: string): string {
  const chars = [...run];
  while (chars.length > 0 && (chars[0] === '.' || chars[0] === '/' || chars[0] === ':')) chars.shift();
  while (chars.length > 0 && (chars[chars.length - 1] === '.' || chars[chars.length - 1] === '/'
    || chars[chars.length - 1] === ':')) chars.pop();
  return chars.join('');
}

/** 阶段 2b：标识符判定（至少含一个结构符，且整段符合标识符字符集）。 */
function isIdentifier(text: string): boolean {
  if (!/[A-Za-z0-9_][A-Za-z0-9_.\-/:]*$/.test(text)) return false;
  return [...text].some((ch) => STRUCTURAL_CHARS.includes(ch));
}

/** CJK 统一表意文字（不含标点/假名）。 */
const CJK_CHAR = /[\u4e00-\u9fff]/;

/**
 * 中文长段判定：去空白后 CJK 字符占比 ≥ 50% 且码点 ≥ 8。
 * 中文没有空格分词，整段进 LIKE 几乎必然零命中（U-05），故对长段做轻量 2-gram 切分；
 * 短中文词（如「回滚重试」4 字）保留整词，避免把正常词打碎。
 */
function isCjkLongSegment(text: string): boolean {
  const chars = [...text].filter((ch) => !/\s/.test(ch));
  if (chars.length < 8) return false;
  const cjk = chars.filter((ch) => CJK_CHAR.test(ch)).length;
  return cjk / chars.length >= 0.5;
}

/** 2-gram 滑窗；含「的/了/吗/呢」的跨词组合通常无检索价值，直接丢弃。 */
function cjkBigrams(text: string): string[] {
  const chars = [...text];
  const grams: string[] = [];
  for (let i = 0; i + 1 < chars.length; i += 1) {
    const gram = chars[i]! + chars[i + 1]!;
    if (/[的了吗呢]/.test(gram)) continue;
    grams.push(gram);
  }
  return grams;
}

/**
 * 抽取检索关键词。
 * 规则：长度按码点 ∈ [2,32]（超长截到 32）；顺序 = 首次出现序；精确串去重；条数 ≤ maxKeywords。
 */
export function extractKeywords(
  message: string,
  maxKeywords: number,
): { keywords: RecallKeyword[]; dropped: RecallDropped[] } {
  const limit = Number.isFinite(maxKeywords) ? Math.max(1, Math.floor(maxKeywords)) : 1;
  const keywords: RecallKeyword[] = [];
  const dropped: RecallDropped[] = [];
  const seen = new Set<string>();

  for (const run of splitRuns(message)) {
    const segment = trimEdges(run);
    if (!segment) {
      dropped.push({ raw: run, reason: 'empty' });
      continue;
    }
    // 中文长段走 2-gram 滑窗（U-05）；其余段保持整词，超长先截断再生效长度下限（33 个 A → 32 个 A）。
    const candidates = isCjkLongSegment(segment) ? cjkBigrams(segment) : [segment];
    for (const candidate of candidates) {
      const codepoints = [...candidate];
      const text = codepoints.length > MAX_LEN ? codepoints.slice(0, MAX_LEN).join('') : candidate;
      if (codepoints.length < MIN_LEN) {
        dropped.push({ raw: candidate, reason: 'too_short' });
        continue;
      }
      if (STOPWORDS.has(text.toLowerCase())) {
        dropped.push({ raw: candidate, reason: 'stopword' });
        continue;
      }
      if (seen.has(text)) {
        dropped.push({ raw: candidate, reason: 'duplicate' });
        continue;
      }
      if (keywords.length >= limit) {
        dropped.push({ raw: candidate, reason: 'over_limit' });
        continue;
      }
      seen.add(text);
      keywords.push({ text, order: keywords.length, origin: isIdentifier(text) ? 'identifier' : 'word' });
    }
  }
  return { keywords, dropped };
}

/**
 * 模式分支唯一入口。raw：整串单元素（空串为 []，不切分不过滤）；keywords：走抽取。
 * 调用方保证 mode 已归一，本函数不再二次回落，避免掩盖配置错误。
 */
export function prepareRecallQuery(
  message: string,
  mode: RecallQueryMode,
  maxKeywords: number,
): PreparedRecallQuery {
  if (mode === 'raw') {
    const text = message.trim();
    return { mode, keywords: text ? [{ text, order: 0, origin: 'word' }] : [], dropped: [] };
  }
  return { mode, ...extractKeywords(message, maxKeywords) };
}

/** 已告警过的非法取值，避免同一进程重复刷日志。 */
const warnedModes = new Set<string>();

/**
 * 白名单归一（K-5）：只认 raw / keywords，其余回落 keywords 并告警一次，绝不抛错。
 * 不使用 z.enum 的原因：配错一个词不应让整个服务起不来。
 */
export function parseQueryMode(raw: string): RecallQueryMode {
  const value = raw.trim().toLowerCase();
  if (value === 'raw' || value === 'keywords') return value;
  if (value && !warnedModes.has(value)) {
    warnedModes.add(value);
    console.warn(`[recall] 未知 AGENT_RECALL_QUERY_MODE=${value}，回落 keywords`);
  }
  return 'keywords';
}

/** 代表记录择优：summary 优先 → updatedAt 新 → sessionId 码元小（确定性）。 */
function betterRecord(a: RecallCandidate, b: RecallCandidate): boolean {
  if (a.source !== b.source) return a.source === 'summary';
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt;
  return a.sessionId < b.sessionId;
}

/** 整体排序：命中词数↓ → updatedAt↓ → sessionId 码元↑（禁用 localeCompare 防 flaky）。 */
function compareCandidates(a: RecallCandidate, b: RecallCandidate): number {
  if (a.matchedKeywords !== b.matchedKeywords) return b.matchedKeywords - a.matchedKeywords;
  if (a.updatedAt !== b.updatedAt) return b.updatedAt - a.updatedAt;
  if (a.sessionId === b.sessionId) return 0;
  return a.sessionId < b.sessionId ? -1 : 1;
}

/**
 * 把「每个关键词一组候选」合并为「每会话一条」并排序（D-12：多词只在上层合并）。
 * 组内同会话已由仓库去重，这里再做纵深防御，避免重复计数。
 */
export function mergeCandidates(groups: RecallCandidate[][]): RecallCandidate[] {
  const best = new Map<string, RecallCandidate>();
  for (const group of groups) {
    const seenInGroup = new Set<string>();
    for (const candidate of group) {
      if (seenInGroup.has(candidate.sessionId)) continue;
      seenInGroup.add(candidate.sessionId);
      const prev = best.get(candidate.sessionId);
      const matchedKeywords = (prev?.matchedKeywords ?? 0) + 1;
      const representative = prev && betterRecord(prev, candidate) ? prev : candidate;
      best.set(candidate.sessionId, { ...representative, matchedKeywords });
    }
  }
  return [...best.values()].sort(compareCandidates);
}