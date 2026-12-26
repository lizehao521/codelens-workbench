/**
 * tool-forge 的规格校验 / 沉淀三问 / 变量替换（纯函数，单测钉死）。
 *
 * 从 tool-forge.tool.ts 拆出（行数棘轮 + C19 消 B 侧复杂度与长函数）：
 * tool-forge.tool.ts 保留 toolForgeTool 定义与薄分发，并 re-export 本模块的公开面
 * （tests 直接 import validateForgeSpec / composeLesson，import 面不变）。
 */
import { fsReadTool } from './fs-read.tool.js';
import { fsListTool } from './fs-list.tool.js';
import { calcEvaluateTool } from './calc-evaluate.tool.js';
import { jsonFormatTool } from './json-format.tool.js';
import { textDiffTool } from './text-diff.tool.js';
import { timeNowTool } from './time-now.tool.js';
import { uuidGenerateTool } from './uuid-generate.tool.js';

/** 允许被宏调用的工具（读/算类）。刻意排除 sys.exec / http.request / fs.write：
 *  宏是「复用读算能力」，不是「批量执行副作用」的通道。 */
const STEP_TOOLS = [fsReadTool, fsListTool, calcEvaluateTool, jsonFormatTool, textDiffTool, timeNowTool, uuidGenerateTool];
const STEP_BY_WIRE = new Map(STEP_TOOLS.map((t) => [t.wireName, t]));
export const OPERATIONS = ['create', 'use', 'recycle'] as const;

/** 工具名：小写字母开头，只允许小写字母/数字/下划线，3-32 位。 */
export const NAME_RE = /^[a-z][a-z0-9_]{2,31}$/;

export interface ForgeStep {
  tool: string;
  args: Record<string, unknown>;
}

/** 造工具前检索到的外部依据（来自 web.search 的结果条目）。 */
export interface ForgeReference {
  title: string;
  url: string;
}

export interface ForgeSpec {
  name: string;
  description: string;
  why_not_existing: string;
  steps: ForgeStep[];
  /** 外部依据：先查别人怎么做，再决定造什么。空数组 = 没做检索（会被闸扣一分）。 */
  references: ForgeReference[];
}

export interface ForgeValidation {
  ok: boolean;
  message: string;
  spec?: ForgeSpec;
}

/**
 * 校验创建请求（纯函数，单测钉死）。
 *
 * 「为什么现有工具不够」至少 8 个字：少于这个长度基本是「因为我想造」，
 * 而这正是纪律要挡的「为一次性问题造工具」。
 */
export function validateForgeSpec(args: Record<string, unknown>): ForgeValidation {
  const name = String(args.name ?? '').trim();
  if (!NAME_RE.test(name)) {
    return { ok: false, message: 'name 必须是 3-32 位小写字母/数字/下划线，且以字母开头' };
  }
  const description = String(args.description ?? '').trim();
  if (description.length < 4) {
    return { ok: false, message: 'description 至少 4 个字，说明这个工具做什么' };
  }
  const why = String(args.why_not_existing ?? '').trim();
  if (why.length < 8) {
    return { ok: false, message: 'why_not_existing 至少 8 个字：现有工具为何不够用' };
  }
  const stepCheck = validateForgeSteps(args.steps);
  if (!stepCheck.ok) return { ok: false, message: stepCheck.message };
  return {
    ok: true,
    message: 'ok',
    spec: { name, description, why_not_existing: why, steps: stepCheck.steps, references: validateReferences(args.references) },
  };
}

/** steps 校验（1-5 步；每步 tool 必须在白名单内，args 必须是对象或缺省）。 */
function validateForgeSteps(rawSteps: unknown): { ok: true; steps: ForgeStep[] } | { ok: false; message: string } {
  if (!Array.isArray(rawSteps) || rawSteps.length === 0) {
    return { ok: false, message: 'steps 必须是非空数组（1-5 步，每步调用一个既有工具）' };
  }
  if (rawSteps.length > 5) {
    return { ok: false, message: 'steps 最多 5 步：更长的流程应拆成多个宏' };
  }
  const steps: ForgeStep[] = [];
  for (const [i, raw] of rawSteps.entries()) {
    const item = (raw ?? {}) as Record<string, unknown>;
    const tool = String(item.tool ?? '').trim();
    if (!STEP_BY_WIRE.has(tool)) {
      return {
        ok: false,
        message: `第 ${i + 1} 步的 tool="${tool}" 不可用；只允许：${[...STEP_BY_WIRE.keys()].join(', ')}`,
      };
    }
    const stepArgs = item.args;
    if (stepArgs !== undefined && (typeof stepArgs !== 'object' || stepArgs === null || Array.isArray(stepArgs))) {
      return { ok: false, message: `第 ${i + 1} 步的 args 必须是对象` };
    }
    steps.push({ tool, args: (stepArgs as Record<string, unknown>) ?? {} });
  }
  return { ok: true, steps };
}

/**
 * 校验外部依据。非法条目直接丢弃而不是整单拒收：
 * 检索结果偶尔带非 http 链接，丢一条不该毁掉整个创建请求。
 */
export function validateReferences(raw: unknown): ForgeReference[] {
  if (!Array.isArray(raw)) return [];
  const out: ForgeReference[] = [];
  for (const item of raw.slice(0, 5)) {
    const o = (item ?? {}) as Record<string, unknown>;
    const url = String(o.url ?? '').trim();
    const title = String(o.title ?? '').trim();
    if (!/^https?:\/\//i.test(url)) continue;
    out.push({ title: title || url, url });
  }
  return out;
}

/**
 * 把「沉淀三问」的答案合成一条 lesson。
 *
 * 三问对应：解决哪一类问题 / 能否变成 π 的修改 / 下次能不能不造工具就解决。
 * 缺任何一问都不许回收 —— 只删不沉淀等于白干（§6 第 6 步）。
 */
export function composeLesson(
  name: string,
  answers: { category?: unknown; to_pi?: unknown; no_tool_next?: unknown },
): { ok: boolean; message: string; lesson?: string } {
  const category = String(answers.category ?? '').trim();
  const toPi = String(answers.to_pi ?? '').trim();
  const noTool = String(answers.no_tool_next ?? '').trim();
  if (category.length < 4 || toPi.length < 4 || noTool.length < 4) {
    return {
      ok: false,
      message: '沉淀三问必须逐条回答（各至少 4 个字）：category / to_pi / no_tool_next',
    };
  }
  return {
    ok: true,
    message: 'ok',
    lesson: `【动态工具沉淀】${name}：解决「${category}」这类问题；可沉淀为 π 的修改：${toPi}；下次同类问题不造工具即可：${noTool}。`,
  };
}

/** `{{input}}` 用本次调用传入的 input 替换；`{{prev}}` 用上一步的 summary 替换。 */
export function substitute(value: unknown, vars: { input: string; prev: string }): unknown {
  if (typeof value === 'string') {
    return value.replaceAll('{{input}}', vars.input).replaceAll('{{prev}}', vars.prev);
  }
  if (Array.isArray(value)) return value.map((v) => substitute(v, vars));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = substitute(v, vars);
    return out;
  }
  return value;
}

export { STEP_BY_WIRE };
