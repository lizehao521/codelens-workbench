/**
 * T-12 受阻检测（stalled）：统计尾部连续「整轮工具全部失败」的轮数。
 *
 * 纯函数、无 IO：按 RunState.tools 的相邻 iteration 分组（不跨空档合并不同 iteration），
 * 只把 status='failed'|'timeout' 视为工具失败；用户主动拒绝（rejected）、策略跳过（skipped）
 * 与「status=success 但带 errorCode」不算工具失败，避免把用户拒绝判成系统受阻（status=error）。
 * 最多回看最近 500 条记录防脏数据拖慢主循环。
 */
import type { RunStateData } from '../../types/run-state.js';

export const STALLED_FAIL_ROUND_LIMIT = 3;

export function isFailedToolRecord(t: { status: string; errorCode: string | null }): boolean {
  return t.status === 'failed' || t.status === 'timeout';
}

export function consecutiveFailedRounds(state: Pick<RunStateData, 'tools'>): number {
  const recent = (state.tools ?? []).slice(-500);
  let streak = 0;
  let end = recent.length;
  while (end > 0) {
    const iter = recent[end - 1]!.iteration;
    let start = end - 1;
    while (start > 0 && recent[start - 1]!.iteration === iter) start -= 1;
    const group = recent.slice(start, end);
    if (group.length === 0 || !group.every(isFailedToolRecord)) break;
    streak += 1;
    end = start;
  }
  return streak;
}
