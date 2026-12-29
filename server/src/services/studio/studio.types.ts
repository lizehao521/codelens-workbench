// 轮 73 · 活动营销流水线 MVP：契约类型（照抄执行单 §3，无逻辑）。
// 确定性模板引擎：零网络、零模型调用、零随机数。

export interface BriefField {
  key: string;
  label: string;
  value: string | null;
  missing: boolean;
}

export interface Intake {
  title: string;
  fields: BriefField[];
  missingKeys: string[];
}

export interface Direction {
  id: string;
  name: string;
  insight: string;
  tone: string[];
  risk: string;
}

export interface Strategy {
  directions: Direction[];
  selectedId: string;
}

export interface CopyModule {
  id: string;
  title: string;
  lines: string[];
}

export interface CopyPack {
  modules: CopyModule[];
  factNotes: string[];
}

export interface VisualBrief {
  style: string;
  palette: string[];
  composition: string[];
  sizes: Array<{ name: string; w: number; h: number }>;
}

export interface VisualAsset {
  name: string;
  svg: string;
  note: string;
}

export interface DeckSlide {
  kind: string;
  title: string;
  lines: string[];
  asset: string | null;
}

export interface StageTiming {
  stage: string;
  ms: number;
}

export interface StudioResult {
  intake: Intake;
  strategy: Strategy;
  copy: CopyPack;
  visualBrief: VisualBrief;
  visuals: VisualAsset[];
  slides: DeckSlide[];
  deckHtml: string;
  timing: StageTiming[];
  totalMs: number;
}

/** 缺失字段占位符（执行单 §4.4）。 */
export const MISSING_PLACEHOLDER = '（待企业提供）';

/** 禁用词黑名单（执行单 §4.3，守护方修正口径：100% 换为 百分之百，避免误伤 CSS）。 */
export const BANNED_WORDS: readonly string[] = [
  '保证', '一定', '百分之百', '销量', '转化率', 'ROI', 'ROAS', '排名第一', '顶级', '唯一',
];

/** 事实红线附加禁语（执行单 §7.2）：文案与产物里不许出现的自证式措辞。 */
export const EXTRA_BANNED_WORDS: readonly string[] = ['实测', '已实现', '已跑通'];

/** 扫描文本中的禁用词命中（返回命中的词列表，空数组 = 干净）。 */
export function findBannedWords(text: string): string[] {
  const hits: string[] = [];
  for (const word of [...BANNED_WORDS, ...EXTRA_BANNED_WORDS]) {
    if (text.includes(word)) hits.push(word);
  }
  return hits;
}