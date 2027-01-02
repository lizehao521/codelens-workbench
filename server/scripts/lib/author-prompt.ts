/**
 * 出题人提示词与提议类型（R149-B2 自 author-task.ts 抽出；函数体零改写）。
 * 依赖 TOOL_CONTRACT / recentRejections（agent-feedback）与 schemaOf（author-inspect）。
 */
import { TOOL_CONTRACT, recentRejections } from './agent-feedback.js';
import { schemaOf } from './author-inspect.js';

export interface Proposal {
  id: string;
  title: string;
  gap: string;
  evidence: string[];
  targetFile: string;
  observable: string;
  boundary: string;
  /** defect=现有行为缺陷（red-baseline）；capability=需新增能力（implement-first）。 */
  gapType?: 'defect' | 'capability';
}

/** 出题人提示词：只看提议 + 靶子的导出面，不给实现。 */
export function authorPrompt(p: Proposal, exportsOfTarget: string, feedback?: string): string {
  // 按缺口类型切换出题口径：defect 严禁造新 API；capability 显式走 implement-first。
  const typeRule =
    p.gapType === 'capability'
      ? `缺口类型：capability（需要新增 API / 字段 / 导出才能满足）。
  → 本判据测试「新增之后应有的行为」。系统会**先由 agent 实现该能力**，再验证这份判据变绿，
    通过后才作为回归尺子固定下来。所以你可以放心测一个现在还不存在的能力。
  → 在 spec 里把 mode 写成 implement-first。`
      : `缺口类型：defect（现有能力在部分输入下行为错误 / 不安全 / 不符合预期）。
  → **判据只能使用靶子当前已实现的公开 API** 来复现并验证这个错误行为。
  → **严禁**要求新增字段、新增参数、新增导出、新增工具方法——如果你的判据需要某个
    现在还不存在的字段（例如你想加一个 nextAction），那是 capability 不是 defect，
    请改测一个真实现有的 bug（比如某个错误处理在某种输入下给了错误的 kind）。
  → 在 spec 里把 mode 写成 red-baseline（现状下判据必须红，采纳后才是回归尺）。
  → **自证要求**：交稿后系统会立刻拿这份判据在**当前代码**上跑一次。如果它**通过（绿）**，
    说明你测的是“现状就对”的行为，不是缺陷 —— 会被直接作废。所以你的断言必须是
    “修复后应有的行为，而当前实现没有做到”，在当前代码上**必然失败（红）**。
  → 只写针对本缺口的断言（本题只 1 条）。**严禁夹带“现状本来就正确”的保护性断言**（硬上限/硬截断仍生效、文件不存在报错、显式参数走原逻辑等）：这些基线即绿、修完也不变，混进去整份判据直接作废。
  → 只测当前已实现、能通过现有公开 API 复现的错误行为；不要断言一个现状就已经成立的期望。
  → 断言只能落在上面契约里**已列出的字段**：ok / summary / data 上现存的键 / error.code / error.kind /
    error.message / error.suggestion。写 error.matches 这类不存在的键会直接编译失败（TS2339）作废。`;
  return `你是出题人。给下面这个能力缺口写一份 vitest 判据。

缺口：${p.gap}
标题：${p.title}
证据：${p.evidence.join('；')}
目标文件：${p.targetFile}
怎么看出修好了：${p.observable}
不能碰的：${p.boundary}

目标文件当前导出的东西（只有签名，没有实现）：
${exportsOfTarget || '（读不到，先按它会导出一个工具定义来写）'}

──── 返回值契约（硬事实，不得发明字段）────
${TOOL_CONTRACT}

──── 合法入参（真实 inputSchema，判据与探针都必须照这个调用）────
${schemaOf(p.targetFile) || '（这个文件没有 inputSchema：按上面的导出签名调用）'}
→ 调用参数**只能**用上面 properties 里列出的键，且 required 里的必须给。
→ 不许自造 \`operations: [...]\` 这类数组包装（实测编过一次，探针直接被 invalid_args 拦住作废）。

──── 你最近被拒的记录（硬事实，同一错法再犯就是浪费一轮）────
${recentRejections(5)}

──── 出题口径（按缺口类型）────
${typeRule}

──── 写判据的硬要求 ────
1. 输出**两个**代码块，不要任何其它文字。
   第一个：完整的 vitest 判据文件，以 \`import { describe, expect, it } from 'vitest';\` 开头。
   第二个：探针文件（形状见最后一段），用来证明你确实知道怎么合法调用这个工具。
2. 判据只允许 import：vitest、目标模块、../src/tools/builtin/index.js、node: 内置模块。
   相对路径以 server/candidates/ 为基准，所以业务模块一律写成 '../src/...'，且用 .js 后缀。
   **不许 import 目标模块之外的业务模块**——不许读实现细节来凑断言。
3. 只写**可观察行为**：给定输入，期望什么输出。不要断言「函数被调用过」这类内部状态。
3a. 工具模块导出的是一个 ToolDefinition 对象，不是函数。调用方式：
    tool.handler!(args, ctx) —— handler 是可选字段，必须写非空断言（叹号），
    否则 tsc 报 "This expression is not callable"（上一版就卡在这里）。
3b. ctx 自己造一个最小对象，字段固定：
    { sessionId, toolCallId, callId, iteration, sandboxRoot: process.cwd(),
      signal: new AbortController().signal, reportProgress: () => {} }
3c. 工具返回值是 { ok, summary?, data?, error? }，error.kind 是那 10 个值之一。
4. 至少 3 条 it，至少 1 条断言成功路径，至少 1 条断言错误路径（错误码或错误种类要具体）。
5. 不许出现 describe.skip / it.skip / it.todo / .only。
6. 不要写注释解释「为什么」，测试名要能说明断言的是什么。
7. 文件以 \`export {};\` 结尾会导致重复导出，不要写。

}${feedback ? `\n──── 上一版编译报错，逐条修掉再交 ────\n${feedback}\n` : ''}

──── 第二个代码块：合法调用探针（必须写）────
吃过一次大亏：出题人把整条命令行塞进 command，工具前置策略直接拒成 invalid_args，
判据四条全红，看起来像「缺口没实现」，其实是**判据自己没走到被测行为**。
所以你要额外写一段探针，用一组合法参数真正调一次 handler，把结果报出来。形状固定：

import { 工具名 } from '../src/tools/builtin/xxx.tool.js';
export async function runProbe(): Promise<void> {
  const ctx = { sessionId: 's', toolCallId: 't', callId: 'c', iteration: 1,
    sandboxRoot: process.cwd(), signal: new AbortController().signal, reportProgress: () => {} };
  // 这里填一组合法参数：必须能过工具的前置校验，且不做破坏性操作、不写文件
  const r = await 工具名.handler!({ /* 合法参数 */ }, ctx);
  const kind = r.error?.kind ?? 'ok';
  const premature = ['invalid_args', 'security', 'not_found', 'internal'].includes(kind);
  console.log('PROBE_RESULT=' + JSON.stringify({
    reachedBehavior: !premature, kind, ok: r.ok,
    message: String(r.error?.message ?? '').slice(0, 160),   // 必须带上，采纳器靠它给出可照改的反馈
  }));
  if (premature) process.exit(2);
}
runProbe();   // 必须自己调一次，否则探针只导出不执行，采纳器收不到 PROBE_RESULT

要求：
- 必须真的调用 handler，并从 r.error.kind 计算 premature，不许写死 true。
- 参数要跟判据成功路径用的是同一套口径；判据里怎么调，探针就怎么调。
- **路径一律用沙箱相对路径**：\`path.relative(process.cwd(), 目标)\`。
  实测踩过：探针传了 \`path.join(process.cwd(), 'tmp.txt')\` 这种绝对路径，
  fs.* 的前置校验按「越界」拒成 kind=security —— 参数其实完全正确，只错在"绝对"。
  只有确实需要绝对路径的工具（很少）才传绝对路径。
  **临时文件直接写在沙箱根（\`probe-<随机>.txt\`），禁用 \`tmp/xxx\` 子目录**：采纳器在全新空目录里跑探针，子目录不存在会抛 ENOENT，探针没机会输出 PROBE_RESULT，整份作废（实测踩过）。
- 探针只用最小、无副作用的调用，**必须能过工具的前置校验（否则会 premature 退出，判据被误判红）**：
  · 如果是写类工具，最小合法调用就是写一个极小的临时文件（如一个字节、随机名），这不算「破坏性」——不要为了「不写文件」去传空 operations / 空 args，那会被 invalid_args 拒掉。
  · 如果判据用的是 operations 数组，探针里的 operations 必须**非空且合法**（至少一条 create），禁止传空数组。
  · 不要跑长命令、不要写重要文件、不要越出沙箱。
- 探针文件不 import vitest，不写 describe/it。

不要写实现代码。两个代码块都要给，缺一个整份作废。`;
}
