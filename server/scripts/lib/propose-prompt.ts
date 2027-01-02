/**
 * Deterministic prompt budgeting for propose-gaps.
 * Keeps the model request below the 32000-char validator and targets 28000.
 */
import { TOOL_CONTRACT, recentExemplars, recentRejections } from './agent-feedback.js';

export interface ProposePromptExtras {
  backlog?: string;
  props?: string;
  rejections?: string;
  exemplars?: string;
  toolContract?: string;
  budgetLimit?: number;
}

export interface ProposePromptSegments {
  tools: string;
  digest: string;
  done: string;
  files: string;
  backlog: string;
  props: string;
  rejections: string;
  exemplars: string;
  toolContract: string;
}

const HARD_LIMIT = 32000;
const TARGET_LIMIT = 28000;

function fit(text: string, limit: number): string {
  const clean = String(text ?? '').replace(/\r/g, '');
  if (clean.length <= limit) return clean;
  const suffix = '\n（已按预算截断；保留可核验摘要）';
  return clean.slice(0, Math.max(0, limit - suffix.length)) + suffix;
}

/** Preserve every done id even when the done summary is over budget. */
export function compressDoneTasks(done: string, limit = 9000): string {
  const clean = String(done ?? '').replace(/\r/g, '');
  if (clean.length <= limit) return clean;
  const ids = Array.from(clean.matchAll(/(?:^|\n)·\s*([a-z0-9][a-z0-9-]*)/g), (m) => m[1]);
  if (ids.length > 0) {
    const idText = `全部已结题 id（去重依据，不可重复提名）：${ids.join('、')}`;
    if (idText.length <= limit) return idText;
  }
  return fit(clean, limit);
}

function compressFiles(files: string[], limit = 4000): string {
  const full = files.join('\n');
  if (full.length <= limit) return full;
  const groups = new Map<string, string[]>();
  for (const file of files) {
    const slash = file.lastIndexOf('/');
    const dir = slash >= 0 ? file.slice(0, slash + 1) : '';
    const groupsForDir = groups.get(dir) ?? [];
    groupsForDir.push(file);
    groups.set(dir, groupsForDir);
  }
  const aggregate = Array.from(groups.entries()).map(([dir, names]) => {
    const sample = names.slice(0, 8).join('、');
    return `${dir || '(root)'}（${names.length} 个；示例 ${sample}${names.length > 8 ? '；其余省略' : ''}）`;
  }).join('\n');
  return fit(aggregate, limit);
}

export function assembleProposePromptSegments(s: ProposePromptSegments): string {
  return `你刚做完一轮「自我升级」，现在轮到你提下一个缺口。

你现在有的工具（最多只读 3 次）：
${s.tools}

可以改的源码文件（targetFile 必须从清单里挑，不要编路径，也不要加 server/ 前缀）：
${s.files}

⚠ 域约束（D1）：只有 **D1 域**的文件能被自动管线采纳——仅 src/tools/ 与 src/utils/ 下的叶子能力。
src/services/、src/middlewares/、src/routes/、src/controllers/ 等属于 D2/D3，自动采纳不了。
优先选这份清单里的 src/tools/ 或 src/utils/ 文件；选了架构层或不存在的路径会被域闸拦下。

最近失败归因（按层聚合）：
${s.digest}

已结题题目（已修缺陷，禁止重复提名）：
${s.done}

已知缺口池：
${s.backlog}

已提过的缺口（禁止重复提名）：
${s.props}

历史错题（同一错法再犯就是浪费一轮）：
${s.rejections}

成功样例：
${s.exemplars}

动手前必须先读源码：最多读 3 次，优先读选中的靶子，必要时再读依赖。
1) 从清单挑 1 个 D1 文件；2) 完整读实现；3) 找出具体输入、当前错误结果、为什么不对。
evidence 第 1 条必须带具体行号（如 fs-write.tool.ts:118），并写清输入、现状、错误原因。
没有行号的 evidence 会被机械筛拒。

工具返回值契约（不得发明字段）：
${s.toolContract}

缺口类型：
· defect（优先）：现有能力在具体输入下错误、不安全或不符合预期，可用现有公开 API复现。
· capability：确实做不到，必须新增 API/字段/导出才行。
请先判定 gapType，observable 中出现「返回/新增/带上字段」时必须标 capability。
不合格反例：「提升代码质量」「优化性能」「让模型更聪明」。

【已结题靶子规则 · 强制（漏填会被机械拒收）】
若选定的 targetFile 出现在上面「已结题靶子」里，说明该文件已有通过判据；此时仍可提名
同一文件的新缺陷，但必须同时填 notCoveredReason（≥10 字），逐项说清：
  (a) 现有判据里哪一个 it 标题 / 断言覆盖了哪些输入；
  (b) 你提名的这个新输入为何不被它覆盖（给出具体差异，如不同参数、分支或取值）。
合格示例："现有 it 只断言缺少列号时报错，未覆盖列号越过文件末尾时的截断行为"。
不合格示例："不一样"、"新缺陷"、"还有问题" → 直接判 DONE_TASK_COVERED 重复提名并丢弃本轮。
写不出 (a)(b) 的实质差别就换一个未被已结题靶子覆盖的 D1 文件，不要硬凑。
预算纪律：最多 3 次读文件，读完立刻输出 JSON，不复述过程，不猜不存在的路径。
不要写判据、测试代码或实现方案。只提名；想不出来输出 {"id":"none"}。

输出格式：第一行必须是左花括号，只有一个 JSON 对象：
{
  "id": "kebab-case-短标识（仅小写字母/数字/连字符，长度 3–41 字符，超长会被机械拒收）",
  "title": "一句话说清缺口（≤30 字）",
  "gapType": "defect 或 capability（二选一）",
  "gap": "现在做不到什么/做错什么（≥10 字，≤80 字）",
  "evidence": ["支撑现象，最多 2 条，第 1 条带行号"],
  "targetFile": "清单里原样的 src/... 路径（必须以 src/ 开头，不要写 server/src/...）",
  "observable": "哪个输入、期望什么结果（≤60 字）",
  "boundary": "这条不能碰什么（≤40 字）",
  "notCoveredReason": "当 targetFile 在已结题靶子里时必填且 ≥10 字：写清现有 it 标题覆盖了什么、为什么漏掉这个新输入；否则省略"
}`;
}

export function buildProposePrompt(
  toolsOrInput: string[] | { tools?: string[]; digest?: string; done?: string; files?: string[] } & ProposePromptExtras,
  digest = '',
  done = '',
  files: string[] = [],
  extras: ProposePromptExtras = {},
): string {
  const isObject = !Array.isArray(toolsOrInput);
  const tools = isObject ? (toolsOrInput.tools ?? []) : toolsOrInput;
  const actualDigest = isObject ? (toolsOrInput.digest ?? '') : digest;
  const actualDone = isObject ? (toolsOrInput.done ?? '') : done;
  const actualFiles = isObject ? (toolsOrInput.files ?? []) : files;
  const actualExtras = isObject ? toolsOrInput : extras;

  const segments: ProposePromptSegments = {
    tools: fit(tools.join('\n'), 1000),
    digest: fit(actualDigest, 1000),
    done: compressDoneTasks(actualDone, 9000),
    files: compressFiles(actualFiles, 4000),
    backlog: fit(actualExtras.backlog ?? '（无）', 800),
    props: fit(actualExtras.props ?? '（无）', 800),
    rejections: fit(actualExtras.rejections ?? recentRejections(5), 800),
    exemplars: fit(actualExtras.exemplars ?? recentExemplars(2), 800),
    toolContract: fit(actualExtras.toolContract ?? TOOL_CONTRACT, 2500),
  };

  let message = assembleProposePromptSegments(segments);
  const targetLimit = Math.min(actualExtras.budgetLimit ?? TARGET_LIMIT, TARGET_LIMIT);
  if (message.length > targetLimit) {
    segments.done = compressDoneTasks(actualDone, 7000);
    segments.files = compressFiles(actualFiles, 3000);
    segments.backlog = fit(segments.backlog, 500);
    segments.props = fit(segments.props, 500);
    segments.rejections = fit(segments.rejections, 500);
    segments.exemplars = fit(segments.exemplars, 500);
    message = assembleProposePromptSegments(segments);
  }

  if (message.length > HARD_LIMIT) {
    throw new Error(
      `PROPOSE_PROMPT_TOO_BIG length=${message.length} hard=${HARD_LIMIT} segments=` +
      JSON.stringify(Object.fromEntries(Object.entries(segments).map(([k, v]) => [k, v.length]))),
    );
  }
  return message;
}
