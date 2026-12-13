/**
 * judge.tower.ts — 判据塔执行（L0–L3）（NEW30 / R25-02 第三刀）。
 *
 * 从 judge.service.ts 抽出「跑塔」这一段：金丝雀自证 → L0 判据 → 工具纪律闸 →
 * 代码修复族读数 → L2 语义 → L3 声明-证据一致性 → 汇总定档。
 *
 * 边界：本模块只做「给定证据与阈值，产出判据与摘要」，不碰 DB、不写库、不读时钟。
 * 落库与快照装配仍留在 judge.service.ts（那是编排职责）。
 */

import { runCanary, type CanaryOutcome } from './canary.js';
import { L0_CRITERIA, type L0Thresholds } from './criteria.js';
import { adversarialClaimEvidence } from './red-team.js';
import { runToolDisciplineGates } from './tool-discipline.js';
import { evalPassRateGate } from './eval-rate.js';
import { summarize } from './summarize.js';
import { unwiredL2, unwiredL3 } from './judge.contract.js';
import type { SemanticAssessor, SemanticEvidence } from './semantic.js';
import type { CriterionVerdict, JudgeEvidence, JudgeSummary, LayerProfile } from './types.js';

export interface TowerInput {
  thresholds: L0Thresholds;
  evidence: JudgeEvidence;
  /** 未注入语义评估器时为 null —— 此时 L2 如实记 unexec。 */
  semanticEvidence: SemanticEvidence | null;
  semantic?: SemanticAssessor;
  profiles: LayerProfile[];
}

export interface TowerOutcome {
  canary: CanaryOutcome;
  /** 金丝雀是否自证通过；false 时 L0 结论全部降级 unexec。 */
  l0Trusted: boolean;
  l0: CriterionVerdict[];
  l2: CriterionVerdict;
  l3: CriterionVerdict;
  discipline: CriterionVerdict[];
  evalRate: CriterionVerdict | null;
  verdicts: CriterionVerdict[];
  summary: JudgeSummary;
}

/**
 * 跑一遍判据塔。纯函数：同样的输入必然得到同样的输出。
 *
 * 顺序是刻意的：金丝雀先跑，它不自证通过时 L0 的绿一律作废（C3）。
 * 覆盖率只算 available 层，unexec 不进分母——这条由 summarize 保证。
 */
export function runTower(input: TowerInput): TowerOutcome {
  const { thresholds, evidence, semanticEvidence, semantic, profiles } = input;

  // ── L1 金丝雀先跑：判据没资格时，后面跑出来的绿一律作废 ────────────────
  const canary = runCanary(thresholds, L0_CRITERIA, semantic);
  const l0Trusted = canary.verdict.status === 'pass';

  const l0 = L0_CRITERIA.map((fn) => fn(evidence, thresholds)).map((v) => {
    if (l0Trusted) return v;
    // 判据本身不可信 → 结论无意义，诚实标注为未执行。
    return {
      ...v,
      status: 'unexec' as const,
      detail: `L0 判据未通过金丝雀自证，本结论作废：${v.detail ?? ''}`.trim(),
    };
  });

  const l2: CriterionVerdict =
    semantic && semanticEvidence ? semantic.assess(semanticEvidence) : unwiredL2();

  // L3：核对「声称完成」与「工具证据」是否一致。没有回答文本时如实报 unexec。
  const l3 = semanticEvidence
    ? adversarialClaimEvidence(evidence, semanticEvidence)
    : unwiredL3();

  const discipline = runToolDisciplineGates(evidence);
  // 代码修复族的目标读数：只在「本轮真跑过 eval.run」时产出，
  // 否则不产出判据（见 eval-rate.ts 的说明），避免污染无关会话的覆盖率。
  const evalRate = evalPassRateGate(evidence);
  const verdicts: CriterionVerdict[] = [
    ...l0,
    canary.verdict,
    ...discipline,
    ...(evalRate ? [evalRate] : []),
    l2,
    l3,
  ];
  const summary = summarize(verdicts, profiles);

  return { canary, l0Trusted, l0, l2, l3, discipline, evalRate, verdicts, summary };
}
