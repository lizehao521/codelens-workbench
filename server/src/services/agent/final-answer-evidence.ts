/**
 * 最终答案的证据门（不阻断执行，只标注可疑陈述）。
 *
 * Agent 幻觉里最危险的一类不是“答错”，而是“声称已执行/已通过/已修改，
 * 但本轮一个工具都没调用”——系统没有任何执行证据可以核验，用户却会把
 * 陈述当成结果。这里只在 executedCalls === 0 且正文出现执行类断言时返回
 * 一条提示，由 run_report.detail 透出；不猜测事实、不改写答案。
 *
 * 测试运行备注：
 *   目的：钉住「零工具 + 执行断言 → 提示」「零工具 + 纯解释 → 不提示」
 *         「有工具调用 → 不提示（证据由 tool_result / trace 提供）」三条契约。
 *   方式：正式用例 `cd server && node node_modules/vitest/vitest.mjs run
 *         tests/final-answer-evidence.test.ts`；
 *         一次性探针  `cd server && node --import tsx ../tmp/rsi-probe42.ts`。
 *   预期：exit 0；纯文本断言，不触网、不写文件。
 */
const EXECUTION_CLAIM_RE =
  /(测试通过|全部通过|检查通过|验证通过|已(?:经)?(?:运行|执行|跑过|修改|写入|创建|删除|落盘|修复)|(?:tests?|typecheck|build)\s+(?:pass|passed|succeed)|I\s+(?:ran|executed|verified))/i;

export function unverifiedExecutionClaim(text: string, executedCalls: number): string | null {
  if (executedCalls > 0) return null;
  if (!EXECUTION_CLAIM_RE.test(text)) return null;
  return '本轮未执行任何工具，正文中的「已执行/已通过/已修改」类陈述缺少工具与落盘证据，请按 UNEXEC 复核';
}