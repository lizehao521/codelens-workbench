/** 判据塔 run.score 的期望值计算（测试夹具，口径与 summarize 一致）。 */
import { criterionScore, type CriterionVerdict } from '../../src/services/judge/types.js';

/**
 * score 走 criterionScore 连续口径：量化判据取 v.score，无读数才用 status 二值兜底；
 * L1（自证层）与 weightExcluded/unexec 不计分。
 * S7 的 pass 带 weightExcluded 被排除，故 score 只由已执行的 L0 决定，不会被抬到 1.0
 * —— 这同时钉住「连续 score 不再被虚记成 1.0」的新口径。
 */
export function expectedJudgeScore(verdicts: CriterionVerdict[]): number {
  const scored = verdicts
    .filter((v) => v.layer === 'L0' && v.status !== 'unexec' && v.weightExcluded !== true)
    .map((v) => criterionScore(v))
    .filter((s): s is number => s !== null);
  return scored.reduce((acc, s) => acc + s, 0) / scored.length;
}
