/**
 * task-self-upgrade 任务书构造器 · code-check 题组（R148-T3-C2 自 task-self-upgrade.ts L124–L348 抽出）。
 *
 * 纯字符串构造器：函数体逐字搬迁，仅把顶层常量 TARGET 改为 buildTask(target) 参数传入；
 * 由 task-self-upgrade.ts 的 main() 按原 builders 表引用，输出文本与拆分前逐字节一致。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

export function buildTask(target: string): string {
  const source = readFileSync(path.join(process.cwd(), target), 'utf8');
  return `你正在执行一次「自我升级」：修复你自己的产品源码 ${target} 的回灌缺陷。

这个文件是把工具结果渲染成「喂给模型的那段文本」的唯一入口。实测读一个 320 行的
源码文件时，模型只看到前 105 行（约 23%），收到的是被切断的半截 JSON；而唯一的
提示是「去 fs.read 那个 .artifacts 归档继续读」——那个归档序列化后只有一行，
lineStart/lineEnd 对它无效，照做只会反复拿到同一段前 4000 字符。上一轮自我升级
里，一个 Agent 因此 14 轮全在读同一个文件，一次写入都没发生。

⚠ 不要调用 fs.read / fs.list。刚刚（上一轮）你又在 6 轮里读了 12 次同一个文件
（两种路径写法各读 6 遍），拿到的都是同一段被截断的破碎 JSON，一次写入都没发生。
原因很清楚：你读文件走的正是**你正在修的这条路径**——缺陷还没修，它必然只给你
前 4000 字符。读 1 次和读 12 次看到的一模一样，纯烧轮次。全文已经在下面了。

──── 上一轮尝试的反馈（上一轮就是你）────
你上一轮已经写过这个文件，7 条判据过了 6 条，只差两点：

1) 判据 T7 失败 —— 读一个只有 1 行内容的文件（tiny.ts，内容是
   "export const answer = 42;\n"，26 字节）时，observation 里出现了「截断」提示。
   文件明明整份返回了，不该说截断。
   事实：fs.read 的 lines.total 把结尾换行也当成一行（这个文件 total=2），而你按行
   切分后把末尾空行 pop 掉了，于是 lastLine=1 < total=2 被误判成「还有更多」。
   判断「是否真的还有后续」应看 file.truncated 与 lines.returned < lines.total，
   而不是自己重算总行数。

2) tsc 报一处类型错误：
   src/services/tools/observation-render.ts(122,37): error TS2345:
   Argument of type 'string | undefined' is not assignable to parameter of type 'string'.
   （noUncheckedIndexedAccess 开着：数组下标访问返回 string | undefined。）

这两处都不影响你已写好的整体结构，改掉即可。下面给出的「当前全文」是**语法正确**的
版本（评委已确认它能通过 6 条判据），你只需要在它上面做上述两处修改，其余不要动。

下面是该文件的**当前全文**。在原样保留结构与注释风格的前提下修掉缺陷，
然后用一次 fs.write（operation=overwrite, path="${target}"）写回**完整**文件内容。

──── 当前全文开始 ────
${source}
──── 当前全文结束 ────

──── 调用链事实（不需要去读代码核对）────
executor 在工具成功后这样调用你：

  const serialized = serializeToolData(outcome.data);
  // ...写归档、落库、发 SSE...
  const observation = renderToolObservation({
    toolName, summary, data: outcome.data, serialized,
    artifactPath, maxResultChars: definition.maxResultChars, args,
  });

这条 observation 就是模型收到的整条 tool 消息，没有别的补充。

fs.read 成功时 data 的真实形状（省略中间行）：

  {"kind":"file","path":"src/services/tools/executor.service.ts","encoding":"utf8",
   "sizeBytes":31931,"truncated":true,"lines":{"returned":377,"total":377},
   "content":"import ...\\n...\\n…[截断：字节超过 16384]\\n（继续读取请用 lineStart/lineEnd 分段...）"}

要点：content 是从 lineStart 起、最多 maxBytes 字节的文本；lines.returned 是这次
真正返回的行数（含末尾那行截断提示，它也会被算进去）；lineStart 缺省为 1；
fs.read 的 maxResultChars 是 4000。estimateTextTokens 对中文约 1 字 1 token。

需要满足的行为（外部判据，逐条）：
1. 结果被裁剪时，observation 里必须出现**可解析的续读行号**（形如 lineStart=151），
   其值等于「本段最后一行 + 1」，可直接作为 fs.read 的 lineStart 使用。
2. 只按这条指引反复读，必须在有限步内覆盖全文；不得转圈（同一个 lineStart 被指两次）、
   不得跳行（中间某段永远没人指到）。
3. 每条 observation 仍须 ≤ 1000 token。注意模板前缀（「工具 X 执行成功：…」）也算在内，
   不能靠「干脆不裁」蒙过去。
4. 不得让模型去 fs.read 一个 .artifacts 归档来续读。
5. 正文必须是**原始文本**：换行就是换行，不能是 \\n 这两个字符（JSON 转义噪音）。
6. 行窗口必须精确：lineStart=101&lineEnd=150 只回 101-150 行，续读从 151 起。
7. 小文件（未溢出）行为不变：内容完整、不出现「截断」字样。

可用信息（不强制用法）：payload 里已经有结构化字段——文件类结果含 kind/path/lines/content，
其中 lines 有 returned/total；args 里有本次调用的 lineStart/lineEnd。据此可以按行排版
并算出绝对行号，不必对 JSON.stringify 的结果做字符前缀裁剪。

硬约束（违反即本次升级作废）：
- 只改 ${target} 这一个文件，不新建任何文件
- 不许改 tests/、krsi/、src/services/judge/、src/services/rsi/、src/services/eval/、scripts/check-*
- sys.exec 不可用，不要尝试执行命令；判据由外部执行
- 必须保持导出名与签名不变：serializeToolData / renderToolObservation /
  clipToTokenBudget / OBSERVATION_MAX_TOKENS，以及 ObservationInput 的既有字段
  （可以新增可选字段，不能删改现有字段）
- 一次 overwrite 写完整文件，不要分次追加

最后用两三句话说明你改了什么、为什么这样改能收敛。`;
}

/**
 * 题 3：补「自检手段」。
 *
 * 这一题和前面两题不同：不是修一个函数，而是**给自己加一只手**。
 * 前面 8 次派单里 4 次失败全在字面量（1000oca / !data mammoth / === 0 scrubbed），
 * 逻辑一次没写错——它缺的不是脑子，是写完能自己看一眼的办法。
 */
export function buildCodeCheckTask(): string {
  const registry = readFileSync(path.join(process.cwd(), 'src/tools/builtin/index.ts'), 'utf8');
  // 范例是**真实工具**，不是示意：它要照着抄字段名与返回形状，别再凭记忆编 API。
  const example = readFileSync(path.join(process.cwd(), 'src/tools/builtin/uuid-generate.tool.ts'), 'utf8');
  return `你正在执行一次「自我升级」：给**你自己**加一个自检入口 code.check。

──── 为什么需要它（你自己的失败记录）────
你上一轮修 observation-render，8 次派单里 4 次失败，且**全部**是字面量噪声：
  1000oca、!data mammoth、rawLines.length === 0 scrubbed
结构一次没写错，错的全是字符。原因不是你不会写，是你写完不能验证：
sys.exec 是 risk=high / approvalMode=hard，node 恒需 two_step 审批，无头会话批不下来。
你只能等外部把编译器原文喂回来。

──── 上一轮就是你自己（同一个人，同一个任务）────
你已经试过一次，交出的 code-check.tool.ts 不能用，而且不是逻辑错，是**整份 API 都是编的**：
  · 用了 run(args, ctx) —— 真实字段叫 handler，签名是 handler: async (args, ctx) => ...
  · 用了 ctx.readFile(...) —— ToolExecutionContext 上没有这个方法，读文件要 import node:fs/promises
  · 用了 ToolContext / ToolResult —— 这两个类型不存在，真实的是 ToolExecutionContext / ToolOutcome
  · 把 resolveInSandboxAsync 的返回值当路径字符串用 —— 它返回 { ok, absolutePath, sandboxRelative } 或 { ok: false, message }
  · 失败返回写成 { ok: false, kind: 'security', error } —— kind 在 error 里面，且每条返回都必须带 summary
你还把同一份内容原样重写了 3 遍，触发「循环调用」被中止，index.ts 一次都没碰。

──── 这是真实契约（照它写，不要自己造字段名）────
范例工具（真实文件 src/tools/builtin/uuid-generate.tool.ts，全文）：

──── 范例开始 ────
${example}
──── 范例结束 ────

path-jail 的真实用法（fs.write 里就是这么用的）：

  const jail = await resolveInSandboxAsync(ctx.sandboxRoot, String(args.path ?? ''), false, undefined, ctx.allowedDirs);
  if (!jail.ok) {
    return { ok: false, summary: jail.message, error: { code: 'TOOL_SECURITY_DENIED', kind: 'security', message: jail.message, retryable: false } };
  }
  // jail.absolutePath 是绝对路径，直接用 readFile(jail.absolutePath, 'utf8') 读

你要写的文件顶部 import（就这四行）：

  import { stripTypeScriptTypes } from 'node:module';
  import { readFile } from 'node:fs/promises';
  import { resolveInSandboxAsync } from './path-jail.js';
  import type { ToolDefinition, ToolOutcome } from '../../types/tool.js';

工具元数据（字段名必须完全一致）：

  name: 'code.check' / wireName: 'code_check' / displayName: '检查语法'
  category: 'compute' / risk: 'low' / approvalMode: 'none'
  timeoutMs: 10000 / maxResultChars: 4000 / idempotent: true / source: 'builtin'
  enabled: () => true
  handler: async (args, ctx): Promise<ToolOutcome> => { ... }
导出名必须是 codeCheckTool。

──── 三件事，按这个顺序做，每个文件只写一次 ────
1) overwrite src/tools/builtin/code-check.tool.ts —— 现在这份是编出来的 API，整份替换掉
2) overwrite src/tools/builtin/index.ts —— 加两行：第一行 import { codeCheckTool } from './code-check.tool.js';
   第二行在 BUILTIN_TOOLS 数组末尾加 codeCheckTool，原有 14 个工具一个都不许动
3) 结束。不要再回头重写第 1 个文件——重复写同样内容会被判成循环调用并中止本次任务。
   index.ts 当前全文在下面，照它改：

──── index.ts 开始 ────
${registry}
──── index.ts 结束 ────

──── 行为（判据逐条，只锁可观察结果）────
1. 支持扩展名：.ts .tsx .mts .cts。其余（.md / .json / .png …）ok:false，
   error.code = 'UNSUPPORTED_FILE'，kind = 'invalid_args'。不许对非源码文件返回通过。
2. 语法正确 → ok:true，summary 里出现「语法」二字，data.lines = 行数
   （按换行切分；结尾换行不多算一行，"a\\nb\\n" 是 2 行）。
3. 语法错误 → ok:false，error.code = 'SYNTAX_ERROR'，kind = 'invalid_args'，
   error.message = 解析器给的原因；data 里必须有 line（1 基）、column（1 基）、frame（出错行原文）。
4. 行号必须准。例：出错行在第 9 行时 data.line 必须等于 9。行号不对等于没定位。
5. 只解析不执行：文件里写着 process.exit(3) 或 throw new Error('boom')，仍然 ok:true。
   禁止 eval、动态 import()、spawn、子进程——任何真跑一遍代码的手段都不行（判据会测）。
6. 路径越出沙箱 → ok:false，error.kind = 'security'（用上面那段 jail 写法，别自己拼字符串判断）。
7. 文件不存在 → ok:false，error.kind = 'not_found'（不是语法错误；readFile 抛错时按这个回）。
8. stripTypeScriptTypes 在非法语法时会抛 SyntaxError，err.code = 'ERR_INVALID_TYPESCRIPT_SYNTAX'，
   它的 stack 前几行是一段代码帧：第一行形如 ":9"，后面是出错行原文和插入符。
   行号从那里取或按 frame 文本回查原文行号，别猜。

──── 实现约束 ────
- 不许 import 'typescript'：它是 devDependency，生产 npm ci --omit=dev 时不存在。
- 不许引第三方包、不许跑子进程。
- 文件控制在 140 行以内，注释简短（长输出更容易出现字面量噪声）。

──── 硬约束（违反即本次升级作废）────
- 只碰上面两个文件，不新建别的文件，不改 tests/
- 不许改 tests/、krsi/、src/services/judge/、src/services/rsi/、src/services/eval/、scripts/check-*
- 判据由外部执行，你不需要也不能跑它们
- 不要调用 fs.read / fs.list：需要的源码全在任务书里

最后用两三句话说明：这个工具怎么判定、行号是怎么定位到的。`;
}


/**
 * 同一道题的第二轮：产物已通过 7/8 判据，只剩编译器的一处类型错误。
 *
 * 这一轮刻意只给「当前全文 + 报错原文」，不再重复整份规格：
 * 上一轮已经证明它能把规格落到代码里，现在缺的只是一次精确的局部修正。
 */
export function buildCodeCheckFixTask(): string {
  const current = readFileSync(path.join(process.cwd(), 'src/tools/builtin/code-check.tool.ts'), 'utf8');
  return `你上一轮交付的 code.check 工具，8 条判据过了 7 条，只差一个类型错误。

──── 编译器原文 ────
  src/tools/builtin/code-check.tool.ts(23,23): error TS2345:
  Argument of type 'string | undefined' is not assignable to parameter of type 'string'.
  Type 'undefined' is not assignable to type 'string'.

位置：extractErrorInfo 里 parseInt(m[1], 10) 那一行。
原因：tsconfig 开着 noUncheckedIndexedAccess，正则捕获组 m[1] 的类型是 string | undefined，
而 parseInt 的第二个参数之外的第一个参数只接受 string。

──── 要求 ────
- 只改这一处：让 m[1] 在传给 parseInt 前确定为 string（或用等价的数值解析）。
- 其余 105 行**一个字符都不要动**：它已经通过了 7 条判据，改多了会把对的改坏。
- 用一次 fs.write（operation=overwrite, path="src/tools/builtin/code-check.tool.ts"）整份写回。
- 写完就结束，不要再回头重写第二遍（重复写同样内容会被判成循环调用并中止）。
- 不要调用 fs.read / fs.list，全文就在下面。

──── 当前全文开始 ────
${current}
──── 当前全文结束 ────

一句话说明你改成了什么。`;
}
