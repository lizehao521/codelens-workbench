/** run 粒度撤销时的快照排序：逆序回放 before 才能把文件还原到 run 开始前的状态。 */

/**
 * 逆序（step/created_at DESC）：后一步的 before 正是前一步的 after，
 * 必须先把最后一步写回，再用更早的 before 依次覆盖，文件才会停在 run 开始前的状态。
 * 正序会把「最后一步之前」的内容留在磁盘上——多步改同一文件时撤销不完整却报 ok=true。
 *
 * 仓储层 listByRun 的 ASC 顺序被 verifyRun/getRun/captureAfter 依赖，不能在那里改；
 * 这里对 filter 返回的新数组反转，单步（step 指定）restore 的语义完全不变。
 */
export function orderSnapshotsForRestore<T extends { step: number | null }>(
  rows: readonly T[],
  step?: number | null,
): T[] {
  return rows.filter((row) => step == null || row.step === step).reverse();
}
