/** 判决明细的原子写入：整批 verdicts 要么全进，要么全不进。 */
import type { Db } from './db.js';
import type { CriterionVerdict } from '../services/judge/types.js';

/**
 * judge_runs 行已由 insertRun 落库，其 executed/total 声明了本次应写的明细数。
 * 逐条 INSERT 中途失败会留下「汇总说执行了 N 条、明细只有 M 条」的不一致，
 * 且 run 已存在、没有重试入口。用一个事务包住整批：要么全进，要么全不进。
 */
export function insertVerdictRows(
  db: Db,
  runId: number,
  sessionId: string,
  verdicts: CriterionVerdict[],
): void {
  const now = Date.now();
  db.transaction(() => {
    for (const v of verdicts) {
      db.run(
        `INSERT INTO judge_verdicts (run_id, session_id, layer, criterion, status, score, detail, data_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          runId,
          sessionId,
          v.layer,
          v.criterion,
          v.status,
          v.score ?? null,
          v.detail ?? null,
          v.data ? JSON.stringify(v.data) : null,
          now,
        ],
      );
    }
  });
}
