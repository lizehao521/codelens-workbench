/**
 * RSI 任务定义：基础演示任务、自改进任务、深度自证任务
 */

import { ROOT, TXT, MISSING } from './constants.js';
import { SELF_RULES, BEHAVIOR_RULES } from './rules.js';

/**
 * 基础演示任务序列：刻意交替「长任务+必失败」与「短任务+全成功」
 * 以制造可被 krsi R5 判定的严格变好读数。
 */
export const TASKS: string[] = [
  `读 ${TXT} 第 1-25 行，用 3 句话总结核心闭环公式，写入 scratch/round-01.md。`,
  `先读 ${TXT} 第 1-25 行；再读 ${MISSING}（它不存在，失败也要如实继续）；最后把闭环公式写入 scratch/round-02.md。`,
  `先用 fs.read 读取 scratch/round-01.md 的第一行，再把「四条铁律」四个名称各一行写入 scratch/round-03.md。`,
  `读 ${TXT} 第 26-60 行，把判据塔 L0-L3 各层回答什么问题整理成表格，写入 scratch/round-04.md。`,
  `读 ${TXT} 第 61-90 行；再读 ${MISSING}（不存在，失败也继续）；把「沉淀三问」写入 scratch/round-05.md。`,
  `先用 fs.read 读取 scratch/round-01.md 的第一行，再把「UNEXEC 绝不等于 PASS」的一句话解释写入 scratch/round-06.md。`,
  `读 ${TXT} 第 1-30 行，举一个「r 没有真的改变 π'」的断环例子，写入 scratch/round-07.md。`,
  `读 ${TXT} 第 31-70 行，用 C1「中心性」区分一个装饰模块和一个强化模块，各举一例写入 scratch/round-08.md。`,
  `读 ${TXT} 第 71-100 行；再读 ${MISSING}（不存在，失败也继续）；把「饱和后该扩什么」写入 scratch/round-09.md。`,
  `先用 fs.read 读取 scratch/round-01.md 的第一行，再把强化内核公式写成一行代码注释写入 scratch/round-10.ts。`,
  `读 ${TXT} 第 101-135 行，把工具生命周期 6 步画成状态流转表写入 scratch/round-11.md。`,
  `读 ${TXT} 第 1-40 行，对比 C3「自证」和 C4「不外推」各自约束闭环哪一段，写入 scratch/round-12.md。`,
];

/** 自改进任务列表 */
export const SELF_TASKS: string[] = [
  `帮你自己写一份能力清单文档。${SELF_RULES}
源文件：src/tools/builtin/index.ts（以及它导出的每个 *.tool.ts 的头部 60 行）
目标文件：docs/tools.md
内容要求：表格列出 10 个内置工具：name / wireName / 类别 / 风险 / 审批模式 / 一句话用途。`,
  `帮你自己写一份判据塔文档。${SELF_RULES}
源文件：src/services/judge/criteria.ts、src/services/judge/types.ts
目标文件：docs/judge-criteria.md
内容要求：说明 L0-L3 分层、每条 L0 判据的通过条件与阈值、unexec 与 pass 的区别、覆盖率口径。`,
  `帮你自己写一份 RSI 闭环文档。${SELF_RULES}
源文件：src/services/rsi/manifest-builder.ts、src/services/rsi/rsi-bridge.service.ts（各读前 80 行）
目标文件：docs/rsi-loop.md
内容要求：画出 Improve(π)=π→Act→τ→Judge→r→Update→π' 的链路，说明 krsi 四态 exit code、R1-R6 判据、anchor 哈希链、证据原像。`,
  `帮你自己的工具测试做一次自证修复。${SELF_RULES}
源文件：src/tools/builtin/calc-evaluate.tool.ts、src/tools/builtin/fs-read.tool.ts
目标文件：tests/tools-http-calc.test.ts（改到能通过）
内容要求：只用 vitest（describe/it/expect），不要用 node:test；断言必须与工具的**真实**返回结构一致，先读源码确认字段名。`,
  `帮你自己的测试统一到 vitest 写法。${SELF_RULES}
源文件：tests/tools-fs-read.test.ts、tests/tools-fs-write.test.ts、tests/tools-text-time.test.ts
目标文件：tests/tools-fs-read.test.ts（重写这一个即可）
内容要求：把 node:test / node:assert 改成 vitest 的 describe/it/expect，保持原有断言语义。`,
];

/** 深度自证任务列表 */
export const BEHAVIOR_TASKS: string[] = [
  `用 fs.write、operation=create 新建 tests/behavior-pure.test.ts。不要读任何文件，按下面契约直接写。

import { describe, it, expect } from "vitest";
import { calcEvaluateTool } from "../src/tools/builtin/calc-evaluate.tool.js";
import { jsonFormatTool } from "../src/tools/builtin/json-format.tool.js";
import { textDiffTool } from "../src/tools/builtin/text-diff.tool.js";

const ctx = { sandboxRoot: process.cwd() } as any;

契约（已核实，直接用）：
1) calcEvaluateTool.handler({ expression: "1+1" }, ctx)
   → ok=true，data.decimal === 2，data.base === 10
2) jsonFormatTool.handler({ input: '{"b":1,"a":2}', mode: "pretty" }, ctx)
   → ok=true，data.output 是字符串，JSON.parse(data.output) 深度等于 {b:1,a:2}
3) textDiffTool.handler({ left: "a\\nb", right: "a\\nc" }, ctx)
   → ok=true，data.additions === 1，data.deletions === 1，data.identical === false

写 3 个 it()，逐个断言上面这些字段。写完回答 done。`,
  `为文件类工具写行为断言。${BEHAVIOR_RULES}
源文件：src/tools/builtin/fs-write.tool.ts、fs-read.tool.ts、fs-list.tool.ts、src/types/tool.ts
目标文件：tests/behavior-fs.test.ts
内容要求：在 os.tmpdir() 建临时目录，用 handler 完成 create → read 回读 → list 列到 → overwrite 覆盖，逐步断言内容与条目；最后再断言读取不存在文件的报错路径。`,
  `用 fs.write、operation=create 新建 tests/behavior-io.test.ts。不要读任何文件，按下面契约直接写。

import { describe, it, expect } from "vitest";
import { httpRequestTool } from "../src/tools/builtin/http-request.tool.js";
import { evaluateExecCommand, execRequiresTwoStep } from "../src/tools/builtin/sys-exec.policy.js";

const ctx = { sandboxRoot: process.cwd() } as any;

契约（已核实，直接用）：
1) httpRequestTool.handler({ url: "http://example.com", method: "FOO" }, ctx)
   → ok=false，error.code === "TOOL_INVALID_ARGS"（非法 method，不发真实请求）
2) evaluateExecCommand("rm", ["-rf", "/"])
   → ok=false，code === "SECURITY_DENIED"
3) evaluateExecCommand("git", ["status"], ["git", "node"])
   → ok=true
4) execRequiresTwoStep("node", []) === true；execRequiresTwoStep("git", ["status"]) === false

写 4 个 it()，逐个断言上面这些字段。写完回答 done。`,
];