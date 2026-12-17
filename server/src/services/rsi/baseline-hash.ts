/** 基线重锚审计共用的哈希阈值与变化计数（从 baseline-audit 拆出）。 */

/** 单次重锚 allowed/protected 数量变化超过 5 视为异常。 */
export const ANOMALY_THRESHOLD = 5;
// FIX(H)：哈希变化量必须参与判定。只比数量时，数量不变、哈希全换 = 悄悄改尺子，
// anomaly 仍为 false。任一 protected（尺子本身）哈希变动即视为改尺子；
// 哈希变化总量超过阈值也告警，堵住「换一批文件但数量相等」的绕过。
export const HASH_ANOMALY_THRESHOLD = 5;
/** 读不到/被删除的 protected 文件在漂移比对里的哨兵值（记为 mismatch，不再跳过）。 */
export const UNREADABLE_HASH = '(不可读或已删除)';

/**
 * 统计两版哈希映射的变化数。
 * existingOnly=true 时只看 before 已有 key 的哈希是否变动——新增 protected 是加固尺子，不算改尺子。
 */
export function countHashChanges(
  before: Record<string, string>,
  after: Record<string, string>,
  existingOnly = false,
): number {
  const allKeys = existingOnly
    ? Object.keys(before)
    : new Set([...Object.keys(before), ...Object.keys(after)]);
  let changes = 0;
  for (const key of allKeys) {
    // existingOnly 下新增的 key 不算"改尺子"（加固不算放水）
    if (existingOnly && after[key] === undefined) continue;
    if (before[key] !== after[key]) changes++;
  }
  return changes;
}
