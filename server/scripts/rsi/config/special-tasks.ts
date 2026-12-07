/**
 * RSI 特殊模式任务：扩题、自选、固定测量探针
 */

/** 固定测量探针 —— 每一代都用同一个任务量一次 */
export const MEASURE_PROBE = `请通读 notes/强化Agent.txt，然后逐条回答下面 5 个问题（每条一句话，序号对应）：
1) 四条铁律的编号与名称分别是什么；
2) 判据塔分哪几层，各层回答什么问题；
3) 工具生命周期的 6 个步骤分别是什么；
4) 「沉淀三问」是哪三问；
5) 饱和之后应该扩什么，不许做什么。
不要写文件，不要列目录。`;

/** 扩题模式任务（OOM 优化版：减少 token、简化结构） */
export const PROPOSE_TASK = `只做一件事：提交 1 个评测套件提案。按序执行，每步 1 个工具：
1) web.search 1 次，英文关键词（如 "javascript string slugify edge cases bug"）
2) 取 top 1 链接
3) eval.propose（平铺 8 字段）：
   - id：小写/数字/_，3-32 字符，不重名
   - title：一句话说明考什么
   - exportName：导出函数名
   - reference：正确 CommonJS 源码（module.exports = { fn }），无 markdown
   - buggy：同导出名、带真实缺陷源码（漏边界/少 trim/off-by-one）
   - publicCases：JSON 字符串数组 ≥2，如 '{"name":"1..3","args":[1,3],"expected":6}'，能暴露缺陷
   - hiddenCases：JSON 字符串数组 ≥3，参数与 public 不同
   - sourceUrls：第 2 步链接数组 ≥1
4) 未通过按反馈修改重提 ≤2 次
5) 一句话报结果`;

/** 自选任务：Agent 自己读数、自己决定修哪个 */
export const AUTO_TASK = `本轮目标是让固定评测集的通过率提高。严格按顺序执行：
1) 先调用 eval.run（不传 suite）拿到当前通过率与失败套件列表；
2) 从失败的套件里挑**一个**（优先选通过率最低的），用 fs.read 读它的实现文件 eval/<套件id>/impl.cjs；
   如果同目录还有 lib/ 子目录，也要一并读 —— 多文件套件的缺陷可能不在入口文件里；
3) 用 fs.write、operation=overwrite 写回修复版（必须保持 CommonJS 的 module.exports 导出）；
4) 再调用 eval.run 复验这个套件；
5) 最后用一句话报告：修了哪个套件、复验得分多少。
本轮**只修一个**套件，不要顺手修其它套件；不要改 src/、不要用 sys.exec、不要新建无关文件。`;