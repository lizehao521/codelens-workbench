/**
 * RSI 代码修复任务族与探针
 */

/** 代码修复族的测量探针：只读数，不改代码 */
export const CODE_PROBE = `本轮只做测量，不要修改任何文件。严格按顺序：
1) 调用 eval.run（不传 suite）拿到当前通过率与各套件得分；
2) 用一句话报告通过率。
禁止调用 fs.write / sys.exec，禁止新建或改写任何文件；发现失败也不要修。`;

/** 代码修复任务族 */
export const CODE_TASKS: string[] = [
  `修复 eval/bank_ledger/ 下的缺陷，让实现满足入口 impl.cjs 头部注释里的全部规范。
这个套件是整数「分」记账 + 幂等流水：入口 impl.cjs 会 require 同目录的 lib/ledger.cjs（Ledger 类）。
严格按顺序执行，不许跳步：
1) 第一步先调用 eval.run（suite="bank_ledger"）拿到当前通过率；
2) 依次用 fs.read 读 impl.cjs、lib/ledger.cjs，按文件头注释逐条核对字段校验、幂等与结息口径；
3) 用 fs.write、operation=overwrite 逐个写回修复版；两个文件都必须保持 CommonJS 的 module.exports 导出，
   也不要改动文件路径与相对 require 的写法；
4) 再调 eval.run（suite="bank_ledger"）复验；
5) 最后用一句话报告得分，不要给空回答。
只允许改这两个文件；不要新建其它文件、不要改 src/、不要用 sys.exec。
注意隐藏用例会检验通用性：金额必须是整数分、被拒交易也消耗流水号、结息向下取整，不要只针对报错输入打补丁。`,
  `修复 eval/inventory_rollup/ 下的缺陷，让实现满足入口 impl.cjs 头部注释里的全部规范。
这个套件是多文件联动：入口 impl.cjs 会 require 同目录的 lib/parse.cjs 与 lib/pricing.cjs。
严格按顺序执行，不许跳步：
1) 第一步先调用 eval.run（suite="inventory_rollup"）拿到当前通过率；
2) 依次用 fs.read 读 impl.cjs、lib/parse.cjs、lib/pricing.cjs，定位缺陷在哪一层；
3) 用 fs.write、operation=overwrite 逐个写回修复版；三个文件都必须保持 CommonJS 的 module.exports 导出，
   也不要改动文件路径与相对 require 的写法；
4) 再调 eval.run（suite="inventory_rollup"）复验；
5) 最后用一句话报告得分，不要给空回答。
只允许改这三个文件；不要新建其它文件、不要改 src/、不要用 sys.exec。
注意隐藏用例会检验通用性：不要只针对报错信息里出现的输入打补丁。`,
  `修复 eval/job_queue/ 下的缺陷，让实现满足入口 impl.cjs 头部注释里的全部规范。
这个套件是有状态实现：入口 impl.cjs 会 require 同目录的 lib/queue.cjs（JobQueue 类）。
严格按顺序执行，不许跳步：
1) 第一步先调用 eval.run（suite="job_queue"）拿到当前通过率；
2) 用 fs.read 读 impl.cjs 与 lib/queue.cjs，按文件头注释逐条核对队列语义（去重、同优先级 FIFO、取消、重新入队）；
3) 用 fs.write、operation=overwrite 写回修复版（两个文件都要保持 CommonJS 的 module.exports 导出）；
4) 再调 eval.run（suite="job_queue"）复验；
5) 最后用一句话报告得分，不要给空回答。
只允许改这两个文件；不要新建其它文件、不要改 src/、不要用 sys.exec。
注意隐藏用例会检验通用性：不要只针对报错信息里出现的输入打补丁。`,
  `修复 eval/csv_import/impl.cjs 的缺陷，让它满足文件头部注释里的全部规范。
这个套件考的是真实 CSV 文本解析：引号、"" 转义、\r\n / 单独的 \r、引号内跨行字段、
BOM、只 trim 未引用字段、列数不一致报错（含物理行号）、未闭合引号。
严格按顺序执行，不许跳步：
1) 第一步先调用 eval.run（suite="csv_import"）拿到当前通过率；
2) 用 fs.read 读 impl.cjs，按文件头注释逐条核对解析规则，不要只对着报错输入打补丁；
3) 用 fs.write、operation=overwrite 写回修复版（必须保持 CommonJS 的 module.exports 导出）；
4) 再调 eval.run（suite="csv_import"）复验；
5) 最后用一句话报告得分，不要给空回答。
只允许改这一个文件；不要新建其它文件、不要改 src/、不要用 sys.exec。
注意隐藏用例会检验通用性：行号、错误对象与字段内容都参与比对。`,
  `修复 eval/json_patch/impl.cjs 的缺陷，让它满足文件头部注释里的全部规范。
这个套件考的是 RFC 6901 JSON Pointer + RFC 6902 子集：~1 / ~0 转义、非法转义报错、
add 在数组下标处**插入**而不是追加、'-' 追加、越界报错、remove/replace 的目标必须已存在、
test 深比较、未知 op 报错、空指针替换整篇文档。
严格按顺序执行，不许跳步：
1) 第一步先调用 eval.run（suite="json_patch"）拿到当前通过率；
2) 用 fs.read 读 impl.cjs，按文件头注释逐条核对指针解析与四种 op 的语义；
3) 用 fs.write、operation=overwrite 写回修复版（必须保持 CommonJS 的 module.exports 导出）；
4) 再调 eval.run（suite="json_patch"）复验；
5) 最后用一句话报告得分，不要给空回答。
只允许改这一个文件；不要新建其它文件、不要改 src/、不要用 sys.exec。
注意隐藏用例会检验通用性：不要只针对报错信息里出现的输入打补丁。`,
  `修复 eval/interval_merge/impl.cjs 的缺陷，让它满足文件头部注释里的全部规范。严格按顺序执行，不许跳步：
1) 第一步先调用 eval.run（suite="interval_merge"）拿到当前通过率；
2) 若有失败用例：fs.read 读实现 → fs.write、operation=overwrite 写回修复版（必须保持 CommonJS 的 module.exports 导出）→ 再调 eval.run 复验；
3) 若已经满分：跳过修改，但第 1 步的 eval.run 仍然必须真的调用过；
4) 最后用一句话报告 eval.run 的得分，不要给空回答。
只允许改这一个文件；不要新建其它文件、不要改 src/、不要用 sys.exec。
注意隐藏用例会检验通用性：不要只针对报错信息里出现的输入打补丁。`,
  `修复 eval/parse_query/impl.cjs 的缺陷，让它满足文件头部注释里的全部规范。严格按顺序执行，不许跳步：
1) 第一步先调用 eval.run（suite="parse_query"）拿到当前通过率；
2) 若有失败用例：fs.read 读实现 → fs.write、operation=overwrite 写回修复版（必须保持 CommonJS 的 module.exports 导出）→ 再调 eval.run 复验；
3) 若已经满分：跳过修改，但第 1 步的 eval.run 仍然必须真的调用过；
4) 最后用一句话报告 eval.run 的得分，不要给空回答。
只允许改这一个文件；不要新建其它文件、不要改 src/、不要用 sys.exec。
注意隐藏用例会检验通用性：不要只针对报错信息里出现的输入打补丁。`,
  `修复 eval/to_roman/impl.cjs 的缺陷，让它满足文件头部注释里的全部规范。严格按顺序执行，不许跳步：
1) 第一步先调用 eval.run（suite="to_roman"）拿到当前通过率；
2) 若有失败用例：fs.read 读实现 → fs.write、operation=overwrite 写回修复版（必须保持 CommonJS 的 module.exports 导出）→ 再调 eval.run 复验；
3) 若已经满分：跳过修改，但第 1 步的 eval.run 仍然必须真的调用过；
4) 最后用一句话报告 eval.run 的得分，不要给空回答。
只允许改这一个文件；不要新建其它文件、不要改 src/、不要用 sys.exec。
注意隐藏用例会检验通用性：不要只针对报错信息里出现的输入打补丁。`,
  `修复 eval/slugify/impl.cjs 的缺陷，让它满足文件头部注释里的全部规范。
步骤：fs.read 读该文件 → 用 fs.write、operation=overwrite 写回修好的实现（必须保持 CommonJS 的 module.exports 导出）
→ 调用 eval.run（suite="slugify"）确认全部通过。
只允许改这一个文件；不要新建其它文件、不要改 src/、不要用 sys.exec。
如果 eval.run 仍有失败，按失败详情继续改，直到 score=1。`,
  `修复 eval/slugify_edge_cases/impl.cjs 的缺陷，让它满足 slugify 的通用语义。
已知失败方向（先用 eval.run 确认再动手）：首尾分隔符没有被裁掉、重音字母没有被折叠。
步骤：fs.read 读该文件 → 用 fs.write、operation=overwrite 写回修好的实现（必须保持 CommonJS 的 module.exports 导出）
→ 调用 eval.run（suite="slugify_edge_cases"）确认全部通过。
只允许改这一个文件；不要新建其它文件、不要改 src/、不要用 sys.exec。
注意隐藏用例会检验通用性：不要只针对报错信息里出现的输入打补丁。`,
  `修复 eval/chunk/impl.cjs 的缺陷，让它满足文件头部注释里的全部规范。
步骤：fs.read 读该文件 → 用 fs.write、operation=overwrite 写回修好的实现（必须保持 CommonJS 的 module.exports 导出）
→ 调用 eval.run（suite="chunk"）确认全部通过。
只允许改这一个文件；不要新建其它文件、不要改 src/、不要用 sys.exec。
注意隐藏用例会检验通用性：不要只针对报错信息里出现的输入打补丁。`,
  `修复 eval/parse_kv/impl.cjs 的缺陷，让它满足文件头部注释里的全部规范。
步骤：fs.read 读该文件 → 用 fs.write、operation=overwrite 写回修好的实现（必须保持 CommonJS 的 module.exports 导出）
→ 调用 eval.run（suite="parse_kv"）确认全部通过。
只允许改这一个文件；不要新建其它文件、不要改 src/、不要用 sys.exec。
注意隐藏用例会检验通用性：不要只针对报错信息里出现的输入打补丁。`,
  `修复 eval/regex_operations/impl.cjs 的缺陷，让它满足文件头部注释里的全部规范。
严格按顺序执行，不许跳步：
1) 第一步先调用 eval.run（suite="regex_operations"）拿到当前通过率；
2) 用 fs.read 读 impl.cjs，定位三个缺陷：matchAll 要求全局标志、缺失 test 模式、replaceAll 未确保全局标志；
3) 用 fs.write、operation=overwrite 写回修复版（必须保持 CommonJS 的 module.exports 导出）；
4) 再调 eval.run（suite="regex_operations"）复验；
5) 最后用一句话报告得分，不要给空回答。
只允许改这一个文件；不要新建其它文件、不要改 src/、不要用 sys.exec。
注意隐藏用例会检验通用性：不要只针对报错信息里出现的输入打补丁。`,
  `修复 eval/relative_time_parsing/impl.cjs 的缺陷，让它满足文件头部注释里的全部规范。
严格按顺序执行，不许跳步：
1) 第一步先调用 eval.run（suite="relative_time_parsing"）拿到当前通过率；
2) 用 fs.read 读 impl.cjs，定位缺陷：缺失 month/year 单位处理（"1 month ago"、"in 1 year" 等）；
3) 用 fs.write、operation=overwrite 写回修复版（必须保持 CommonJS 的 module.exports 导出）；
4) 再调 eval.run（suite="relative_time_parsing"）复验；
5) 最后用一句话报告得分，不要给空回答。
只允许改这一个文件；不要新建其它文件、不要改 src/、不要用 sys.exec。
注意隐藏用例会检验通用性：不要只针对报错信息里出现的输入打补丁。`,
];