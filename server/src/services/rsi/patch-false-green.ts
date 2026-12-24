/**
 * 片9 · 补丁触碰基线 protected 文件时的对抗验证（R22-C1）。
 *
 * 修的是「空转」：rsi-apply.controller 原先调用
 *   verifyBaselineChange(before === after 的同一份快照, testSource = '')
 * —— before 与 after 逐字段相同，四条检查恒通过 → `passed` 永远 true →
 * 告警分支永不执行（假绿护栏）。且 `baseline-audit` 注释承诺的
 * 「复用 cross-generation-adversarial 的 assessFalseGreen 逻辑」从未被调用。
 *
 * 现在走 cross-generation-adversarial 的 assessFalseGreen：
 *   · skip / todo / .only / xit / xdescribe 检测（补丁新增行）
 *   · 断言弱化检测（补丁 diff 的 -/+ 行：toEqual→toContain / toBe→toEqual / …）
 *   · 集合缩减（此处不适用：protected 数量不由补丁本体的 patch 文本改变）
 *
 * 纯函数：不改文件、不读库 —— 由调用方决定「告警推给人」。
 */
import { assessFalseGreen, type FalseGreenAssessment } from './cross-generation-adversarial.js';

export interface PatchFalseGreenResult {
  readonly passed: boolean;
  readonly assessment: FalseGreenAssessment;
  readonly reasons: readonly string[];
}

/** 从 unified diff 里取新增行（排除 `+++` 文件头），返回无前缀的源码文本。 */
export function patchAddedLines(patch: string): string {
  return patch
    .split('\n')
    .filter((l) => l.startsWith('+') && !l.startsWith('+++'))
    .map((l) => l.slice(1))
    .join('\n');
}

/**
 * 评估一个补丁的「假绿」风险。
 *
 * @param patch            unified diff 全文（-/+ 行为断言弱化检测的输入）
 * @param protectedCount   基线 protected 文件数（与补丁后同值 → 集合缩减不适用）
 */
export function assessPatchFalseGreen(patch: string, protectedCount: number): PatchFalseGreenResult {
  const added = patchAddedLines(patch);
  // baselineCount === actualCount：补丁文本本身不改变 protected 集合（删/减由 touched 判定负责）。
  const assessment = assessFalseGreen(added, protectedCount, protectedCount, {}, patch);
  const reasons: string[] = [];
  if (assessment.skipDetection.hasRisk) {
    reasons.push(
      `skip/.only 命中: ${assessment.skipDetection.patterns.map((p) => `${p.kind}@${p.line}`).join(', ')}`,
    );
  }
  if (assessment.assertionWeakening.hasRisk) {
    reasons.push(
      `断言弱化命中: ${assessment.assertionWeakening.patterns.map((p) => `${p.kind}@${p.line}`).join(', ')}`,
    );
  }
  if (assessment.exclusionAnomaly.hasRisk) {
    reasons.push(`集合异常缩减: ${assessment.exclusionAnomaly.reason}`);
  }
  return { passed: assessment.passed, assessment, reasons };
}
