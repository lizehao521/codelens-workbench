/**
 * 召回巩固配置（RECALL_CONSOLIDATION_*）：把环境变量解析成 runRecallSlot 可吃的 consolidation 入参。
 *
 * 为什么独立成模块：agent-loop 不直接读 env，数值合法性（NaN/负数）与异常都在此收敛，
 * 任何失败一律返回 undefined（= 不巩固，零回归），全函数不抛错。
 */

/** 解析数值环境变量：非法（NaN/负数）时回落到默认值。 */
function parsePositiveNumber(raw: string | undefined, fallback: number): number {
  const parsed = raw === undefined ? NaN : Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

/**
 * 读 RECALL_CONSOLIDATION_* 环境变量并返回巩固参数；
 * 未启用（RECALL_CONSOLIDATION_ENABLED !== '1'）或解析异常时返回 undefined。
 */
export function recallConsolidationConfig():
  { now: number; halfLifeMs: number; minTrust: number } | undefined {
  try {
    if (process.env.RECALL_CONSOLIDATION_ENABLED !== '1') return undefined;
    const halfLifeHours = parsePositiveNumber(
      process.env.RECALL_CONSOLIDATION_HALF_LIFE_HOURS, 72,
    );
    const minTrust = parsePositiveNumber(
      process.env.RECALL_CONSOLIDATION_MIN_TRUST, 0.3,
    );
    const now = Date.now();
    if (!Number.isFinite(now)) return undefined;
    return { now, halfLifeMs: halfLifeHours * 3_600_000, minTrust };
  } catch {
    return undefined;
  }
}
