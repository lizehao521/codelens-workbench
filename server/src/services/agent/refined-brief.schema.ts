/**
 * 任务书契约 RefinedBrief（闸门-2 的判据载体）。
 *
 * 关键约束：只接受「严格符合契约的 JSON」。
 *  - 模型返回非 JSON → invalid_json；
 *  - JSON 但缺字段/空数组/多余字段 → schema_invalid。
 * **绝不**做「尽力解析成文本」兜底：把一段自由文本塞进执行模型的 system prompt，
 * 等于让未经校验的内容支配执行模型，闸门形同虚设。
 */

import { z } from 'zod';

export const RefinedBriefSchema = z.strictObject({
  version: z.literal(1),
  goal: z.string().trim().min(1).max(500),
  constraints: z.array(z.string().trim().min(1).max(200)).max(20),
  steps: z.array(z.string().trim().min(1).max(300)).min(1).max(20),
  acceptance: z.array(z.string().trim().min(1).max(300)).min(1).max(20),
  openQuestions: z.array(z.string().trim().min(1).max(300)).max(10),
  /** 生成任务书的模型标识（追溯用；由服务端覆写，不信任模型自报）。 */
  sourceModel: z.string().trim().min(1).max(128),
});

export type RefinedBrief = z.infer<typeof RefinedBriefSchema>;

export type BriefParseResult =
  | { ok: true; brief: RefinedBrief }
  | { ok: false; reason: 'invalid_json' | 'schema_invalid'; detail: string };

/** detail 只保留可读摘要，避免把整段模型输出写进 SSE / 日志。 */
const DETAIL_MAX = 300;

function briefDetail(text: string): string {
  return text.length <= DETAIL_MAX ? text : `${text.slice(0, DETAIL_MAX)}…`;
}

/**
 * 去掉 markdown 代码围栏（```json / ```）。
 *
 * 这是**唯一**的归一化：模型常把 JSON 包在围栏里，这是格式噪声而非内容差异。
 * 去围栏后仍必须能被 JSON.parse —— 不做更宽松的提取（例如截取第一个 `{`）。
 */
export function stripCodeFence(raw: string): string {
  const text = raw.trim();
  const fenced = /^```[a-zA-Z0-9_-]*\s*\n?([\s\S]*?)\n?```$/.exec(text);
  return fenced ? fenced[1]!.trim() : text;
}

export function parseRefinedBrief(raw: string, sourceModel: string): BriefParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripCodeFence(raw));
  } catch {
    return { ok: false, reason: 'invalid_json', detail: briefDetail(`不是合法 JSON：${stripCodeFence(raw)}`) };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, reason: 'schema_invalid', detail: '顶层必须是对象' };
  }
  // sourceModel 由服务端覆写：模型自报的来源不可信，追溯必须指向真实调用目标。
  const checked = RefinedBriefSchema.safeParse({ ...(parsed as Record<string, unknown>), sourceModel });
  if (!checked.success) {
    const issues = checked.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    return { ok: false, reason: 'schema_invalid', detail: briefDetail(issues) };
  }
  return { ok: true, brief: checked.data };
}

/**
 * 把任务书转成注入 system prompt 的文本段。
 * 放在 schema 模块内：格式与契约同源，避免注入文案与校验字段漂移。
 */
export function formatBriefSection(brief: RefinedBrief): string {
  const list = (items: string[]): string => (items.length ? items.map((item) => `- ${item}`).join('\n') : '- （无）');
  return [
    '【任务书（Refine 产物）】',
    `目标：${brief.goal}`,
    '约束：',
    list(brief.constraints),
    '步骤：',
    brief.steps.map((step, i) => `${i + 1}. ${step}`).join('\n'),
    '验收标准：',
    list(brief.acceptance),
    ...(brief.openQuestions.length ? ['待澄清问题：', list(brief.openQuestions)] : []),
  ].join('\n');
}