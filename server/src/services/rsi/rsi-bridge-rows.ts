/**
 * rsi-bridge 的 DB 行 → CriterionVerdict 映射与多样本分组（R149-B3 自 rsi-bridge.service.ts 抽出；行为等价）。
 */
import type { CriterionVerdict } from '../judge/types.js';

export interface VerdictRow {
  layer: string;
  criterion: string;
  status: string;
  score: number | null;
  detail: string | null;
}

export interface RecentVerdictRow extends VerdictRow {
  run_id: number;
}

/** 近 N 次判决行（fetchRecentVerdicts 用）：score 为 null 时**不写** score 键。 */
export function toRecentVerdict(r: VerdictRow): CriterionVerdict {
  return {
    layer: r.layer as CriterionVerdict['layer'],
    criterion: r.criterion,
    status: r.status as CriterionVerdict['status'],
    detail: r.detail ?? undefined,
    ...(r.score === null ? {} : { score: r.score }),
  };
}

/** 历史判决行（fetchPrevManifest 重建用）：score 恒写（null → undefined）。 */
export function toStoredVerdict(r: VerdictRow): CriterionVerdict {
  return {
    layer: r.layer as CriterionVerdict['layer'],
    criterion: r.criterion,
    status: r.status as CriterionVerdict['status'],
    score: r.score ?? undefined,
    detail: r.detail ?? undefined,
  };
}

/** 按 run 分组（最新在前），最多收最近 limit 次；更早的行不再收集（break 语义与原实现一致）。 */
export function groupRecentVerdicts(rows: RecentVerdictRow[], limit: number): CriterionVerdict[][] {
  const byRun = new Map<number, CriterionVerdict[]>();
  for (const r of rows) {
    let list = byRun.get(r.run_id);
    if (!list) {
      if (byRun.size >= limit) break; // 只要最近 N 次，更早的不再收集
      list = [];
      byRun.set(r.run_id, list);
    }
    list.push(toRecentVerdict(r));
  }
  return [...byRun.values()];
}
