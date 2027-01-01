/**
 * task-self-upgrade 任务书构造器 · 列号/局部修改/运行时题组（R148-T3-C2 自 task-self-upgrade.ts L350–L579 抽出）。
 *
 * 纯字符串构造器：函数体逐字搬迁（含原 JSDoc），仅补 export；
 * 由 task-self-upgrade.ts 的 main() 按原 builders 表引用，输出文本与拆分前逐字节一致。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * 题 5：「只报行、不报列」。
 *
 * code.check 上线后 extractErrorInfo 把 column 写死成 1。对模型来说这等于
 * 「在第 93 行有错，但 240 行你自己找」——它上一轮反复凭空插入词，一部分原因
 * 就是反馈只到行，它得靠肉眼在整行里定位。这一题把列号接上。
 */
export function buildCodeCheckColumnTask(): string {
  const source = readFileSync(path.join(process.cwd(), 'src/tools/builtin/code-check.tool.ts'), 'utf8');
  return `你正在执行一次「自我升级」：修复你自己的产品源码 src/tools/builtin/code-check.tool.ts
的位置反馈缺陷 —— 它只报行号，列号恒为 1。

──── 现象 ────
你上一轮给自己写了 code.check（只解析不执行的自检工具）。它能报出「第几行出错」，
但 extractErrorInfo 里直接写了 column: 1，于是每一次报错都告诉你「列位置在行首」。
对你来说这等于：告诉你第 93 行有错，然后让你在 240 个字符里自己找。
上一轮你连续三次在同一个位置写出 1000oca 这种字面量噪声，反馈只到行是原因之一。

──── 要求（按判据，逐条）────
1. 语法错误时，data.column 必须指向**该行内实际出错的字符**（1-based）。
   四类真实笔误的期望落点：
   · export const B = fooo bar baz;  → 指向 bar
   · const b = 1000oca;              → 指向 oca
   · const g = f(1;                  → 指向那个分号 ;
   · if (rawLines.length === 0 scrubbed) {} → 指向 scrubbed
2. data.line 必须仍然准确（不能为了算列把行搞错）。
3. column 必须是 1..该行长度+1 之间的真实值，不能是编出来的数。
4. 合法文件仍然返回 ok，且不报出错行（line 为 0 或缺省）。
5. 算不出列号时要**退回 1**，不能抛异常、不能让整个工具失败。

──── 可用线索（这是 API 真值，不是要求）────
Node 抛出的 SyntaxError 的 message 里没有列号，但 **stack 里有**。格式是：
  第 1 行：":<行号>"
  接着若干行：源码上下文（最后一行就是出错行）
  再一行：只有空格和 ^ 的指示行，^ 的起始位置就对应出错列的 1-based 位置
也就是说，把 stack 按换行切开，找到只由空格与 ^ 组成的行，它的 ^ 前空格数 + 1 就是列。
注意上下文可能有两行，^ 只对齐**最后一行**源码。

──── 约束（违反即本次升级作废）────
- 只改 src/tools/builtin/code-check.tool.ts 这一个文件，不新建文件
- 不许改 tests/、krsi/、src/services/judge/、src/services/rsi/、src/services/eval/、scripts/
- 不许改导出名（codeCheckTool 必须仍在）、不许改工具名与 inputSchema
- 写完用 code.check 检查一遍这个文件的语法（你自己造的工具，现在能用了）
- 优先用 fs.write 的 operation=replace 只改 extractErrorInfo 一处，不要整份重抄
  （整份重抄正是上一次带进 1000oca 这类噪声的原因）

──── 当前全文开始 ────
${source}
──── 当前全文结束 ────

最后用两三句话说明你改了什么。`;
}

/**
 * 题 4：补「改动粒度」。
 *
 * 前三轮它每次都要整份重写目标文件（fs.write 只有 create/overwrite/append）。
 * 377 行重写一次就带噪声：三次编译失败全部来自「重抄一遍」。上一轮为了改
 * 一行 parseInt，又重写了 106 行。这一题就是让 write 支持精确局部修改。
 */
export function buildFsReplaceTask(): string {
  const source = readFileSync(path.join(process.cwd(), 'src/tools/builtin/fs-write.tool.ts'), 'utf8');
  return `你正在执行一次「自我升级」：给 fs.write 加一个 replace 操作，让你能**只改一处**。

──── 为什么需要它（你自己的成本记录）────
你现在只有 create / overwrite / append。想改一行，就必须把整份文件重抄一遍：
  · 修 observation-render 时重写 377 行，三次编译失败全是重抄时带进的噪声
    （1000oca、!data mammoth、rawLines.length === 0 scrubbed）
  · 上一轮为了改一个 parseInt 的参数类型，重写了整份 106 行文件
重抄的长度就是出错概率。补上精确局部修改，等于把这条误差来源拿掉。

──── 好消息：你现在有自检手段了 ────
你已经有了 code.check（上一轮你自己加的工具，approvalMode=none，不需要审批）。
写完本文件后，**先调用 code.check 检查 src/tools/builtin/fs-write.tool.ts 的语法**，
它报错就按它给的行号修一次；它通过再结束。这是你第一次能在交卷前自己看一眼。

──── 要改的文件（只有这一个）────
src/tools/builtin/fs-write.tool.ts —— 用一次 fs.write overwrite 整份写回。

──── 当前全文 ────
${source}
──── 全文结束 ────

──── 要加的东西 ────
1. OPERATIONS 里加 'replace'（description 里也提一句）
2. inputSchema.properties 里加两个字段：
     oldText: { type: 'string', description: '要被替换的原文片段（必须在文件里恰好出现一次）', maxLength: 200000 }
     newText: { type: 'string', description: '替换成的新片段', maxLength: 200000 }
3. handler 里加 replace 分支（走 path-jail 的 forWrite=true，与其它写操作一致；
   .git 执行面拦截必须继续生效，不许绕过）

行为（判据逐条，只锁可观察结果）：
1. 恰好命中 1 处 → 只替换那一处，其余字节完全不变；返回 ok:true，data.replaced = 1。
2. 命中 0 处 → ok:false，error.code = 'REPLACE_NO_MATCH'，kind = 'invalid_args'，**不写文件**。
3. 命中多处 → ok:false，error.code = 'REPLACE_AMBIGUOUS'，data.matches = 命中次数，**不写文件**。
   （静默替换多处会连带改坏没打算改的地方，所以必须拒绝并要求给更长的上下文。）
4. oldText 与 newText 完全相同 → ok:false，kind = 'invalid_args'（空操作不是一次修改，
   报成功会让 Agent 以为改动已生效）。
5. 多行片段（oldText 里含换行）必须能跨行匹配，替换后行数按实际变化。
6. **行尾必须保住**：文件是 CRLF、而 oldText 用 LF 写时，仍要能命中；
   替换后写回必须保持原有行尾（CRLF 文件写回还是 CRLF）。
   直接把整个文件改成 LF，等于让 git 认为「整份文件都变了」——那正是这一题要消灭的东西。
7. 文件不存在 → ok:false，kind = 'not_found'，**不要顺手创建**。
8. 路径越界 → kind = 'security'；.git/hooks/* 与 .git/config 仍然拒绝（沿用现有拦截逻辑）。
9. 现有 create/overwrite/append/rename/delete/purge 的行为一个都不许变（有 20+ 条既有用例）。

实现提示（不强制）：
- 读原文件文本 → 数命中次数 → 按命中位置切成三段拼接（前段 + newText + 后段）→ 写回。
- 不要用 replaceAll / split().join()：前者会全替换，后者拿不到命中次数。
- 行尾：先看原文是否含 '\\r\\n'；匹配前把 oldText 的 '\\n' 归一化成原文的行尾，
  替换后再按原文行尾写回。
- 命中次数为 0 或多于 1 时，直接返回，不要走到写文件那一步。

──── 硬约束（违反即本次升级作废）────
- 只改这一个文件，不新建文件，不改 tests/
- 不许改 tests/、krsi/、src/services/judge/、src/services/rsi/、src/services/eval/、scripts/check-*
- 完整保留现有的 git 执行面拦截与 path-jail 用法
- 写完后调用 code.check 自检；通过后立刻结束，不要反复重写同一文件
  （重复写同样内容会被判成循环调用并中止本次任务）
- 不要调用 fs.read / fs.list，全文在任务书里

最后用两三句话说明：replace 怎么定位、行尾是怎么保住的。`;
}

/**
 * 题 4 的第二轮：replace 已经基本能用了（8 条判据过 7），只剩行尾那一条。
 *
 * 这一轮刻意**不给全文**，要求它用自己刚加上的 replace 去改那一行：
 * 既是修 bug，也是这个新能力第一次在真实任务里被使用。
 */
export function buildFsReplaceFixTask(): string {
  return `你上一轮给 fs.write 加的 replace，8 条判据过了 7 条，只剩 C6（行尾）。

──── 失败原文 ────
  期望：const a = 1;\\r\\nconst b = 20;\\r\\nconst c = 3;\\r\\n
  实际：const a = 1;\\r\\nconst b = 20;\\nconst c = 3;\\r\\n

即：CRLF 文件里插进去的那一段是 LF，整个文件的行尾被改混了。
根因在 replace 分支的这一行（第 209 行，整行原文）：

      const replacement = crlf ? newText.replace(/\\r\\n/g, '\\n') : newText;

方向反了：crlf 为真时应该把 newText 里的换行**统一成 CRLF**，而不是统一成 LF。
LF 文件那一侧同理（newText 里若带 CRLF，要归一成 LF），否则同一处仍然会漏。

──── 要求 ────
- 用 fs.write operation=replace，只改这一行。oldText 用上面给出的整行原文（含前导 6 个空格），
  newText 是你修正后的整行。**不要用 overwrite 重写整份文件**——那正是这题要消灭的做法。
- 如果 replace 返回 REPLACE_AMBIGUOUS，说明这一行在文件里不唯一，把 oldText 向下多带一行上下文，
  不要退回去用 overwrite。
- 别改动 replace 分支的其它逻辑：C1–C5、C7、C8 都已经是绿的，改多了会把对的改坏。
- 改完调用 code.check 检查 src/tools/builtin/fs-write.tool.ts，通过就结束；
  若它报语法错，按行号再 replace 一次。
- 不要调用 fs.read —— 这行原文就在上面。

一句话说明你改成了什么。`;
}

/**
 * 题 6：补「运行时验证」。
 *
 * 前五题补的都是「写得出 / 改得准 / 语法对不对」。这一题补的是最后一环：
 * **行为对不对**。C6 行尾那次就是活证据——语法过了、类型过了、判据红在行为。
 */
/**
 * 题 6 第一步：只写骨架 + 安全校验 + 注册。
 *
 * 为什么拆：一次要它写 200 行并自查，实测连续失败（研究 17 次 → 写 30k 字符计划 →
 * 输出上限用完 → 零落盘）。二分实验证明链路没问题：任务缩到「建一个文件写一句话」，
 * 91 秒就调了两次工具。所以这一份任务书刻意短：只要求 50 行左右、三个校验、一次注册，
 * 判据也只验这些。执行逻辑留给第二步。
 */
export function buildTestRunScaffoldTask(): string {
  const registryRaw = readFileSync(path.join(process.cwd(), 'src/tools/builtin/index.ts'), 'utf8');
  const already = /\btestRunTool\b/.test(registryRaw);
  const regTail = registryRaw
    .split('\n')
    .filter((l) => !l.includes('testRunTool'))
    .slice(-18)
    .join('\n');
  const step2 = already
    ? 'index.ts 里已经有 testRunTool 了，不用再改。'
    : "给 src/tools/builtin/index.ts 加两行（用 fs.write operation=replace，不要 overwrite 整份）：\n"
      + "  ① oldText:  import { codeCheckTool } from './code-check.tool.js';\n"
      + "     newText:  这一行 + 换行 + import { testRunTool } from './test-run.tool.js';\n"
      + '  ② oldText:    codeCheckTool,\\n];\n'
      + '     newText:     codeCheckTool,\\n  testRunTool,\\n];';
  return `给**你自己**加一个新工具 test.run 的骨架。这一步只做三件事，50 行左右，不写执行逻辑。

──── 要写的文件（新建）────
src/tools/builtin/test-run.tool.ts，导出 \`testRunTool\`。

元数据照抄（一个字段都别改）：
  name:'test.run' / wireName:'test_run' / displayName:'跑测试'
  category:'compute' / risk:'medium' / approvalMode:'none'
  timeoutMs:120000 / maxResultChars:4000 / idempotent:false / source:'builtin'
  enabled:() => true
inputSchema：
  properties: { file: {type:'string', maxLength:512}, timeoutMs: {type:'number'} }
  required: ['file']，additionalProperties: false

handler 里只做三件事，顺序不能变：
1) const jail = await resolveInSandboxAsync(ctx.sandboxRoot, file, false, undefined, ctx.allowedDirs)
   !jail.ok → { ok:false, summary: jail.message,
                error:{ code:'TOOL_SECURITY_DENIED', kind:'security', message: jail.message } }
2) file 不匹配 /^tests\\// 或不以 .test.ts 结尾 →
   { ok:false, error:{ code:'UNSUPPORTED_TARGET', kind:'invalid_args', message:'只接受 tests/ 下的 .test.ts' } }
3) !existsSync(jail.absolutePath) → { ok:false, error:{ code:'NOT_FOUND', kind:'not_found', message:'测试文件不存在' } }
4) 以上都过 → 这一步**不要执行任何东西**，直接返回
   { ok:false, summary:'尚未实现执行', error:{ code:'NOT_IMPLEMENTED', kind:'internal', message:'执行逻辑待补' } }
   返回 ok:true 就是谎报——判据 A6 专门查这个。

import 就这三行：
  import { existsSync } from 'node:fs';
  import { resolveInSandboxAsync } from './path-jail.js';
  import type { ToolDefinition, ToolOutcome } from '../../types/tool.js';

resolveInSandboxAsync 的返回值是 { ok:true, absolutePath, sandboxRelative } 或
{ ok:false, code, message }——不是路径字符串，别当字符串用。

──── 第二件事：注册 ────
${step2}

index.ts 末尾长这样（照它改）：
${regTail}

──── 做完就停 ────
用 code.check 查一下这两个文件的语法，通过就结束，只回一句「已建骨架并注册」。
不要写执行逻辑，不要读别的文件，不要解释。`;
}
