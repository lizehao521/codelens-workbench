/**
 * page_designs 表的对抗记录读写（迁移 022 增列）。
 *
 * 为什么独立成文件：adapt_plans 走 `saveAdversaryRecord`（`UPDATE adapt_plans WHERE id = planId`），
 * 页面设计的 designId 不是 planId → 旧实现 0 行受影响、对抗记录**静默丢弃**（假接线）。
 * 这里把对抗记录落到 page_designs 自己的列上（同表持久化，4 表约束不变）。
 */
import { randomUUID } from 'node:crypto';
import type { Db } from '../../repositories/db.js';
import type { AdversaryRecord } from './types.js';
import { parseJsonOr } from './json-columns.js';

interface PageDesignAdversaryRow {
  id: string;
  adversary_record_id: string | null;
  adversary_enabled: number;
  adversary_round_limit: number;
  adversary_actual_rounds: number;
  adversary_converged: number;
  adversary_degraded: number;
  disputes: string;
  verdicts: string;
}

/** 写入 page_designs 的对抗记录列（事务内回写 adversary_record_id），返回 recordId。 */
export async function savePageDesignAdversaryRecord(db: Db, record: AdversaryRecord, designId: string): Promise<string> {
  const recordId = randomUUID();
  db.transaction(() => {
    db.run(
      `UPDATE page_designs SET
         adversary_record_id = ?,
         adversary_enabled = ?,
         adversary_round_limit = ?,
         adversary_actual_rounds = ?,
         adversary_converged = ?,
         adversary_degraded = ?,
         disputes = ?,
         verdicts = ?
       WHERE id = ?`,
      [
        recordId,
        record.enabled ? 1 : 0,
        record.roundLimit,
        record.actualRounds,
        record.converged ? 1 : 0,
        record.degraded ? 1 : 0,
        JSON.stringify(record.disputes),
        JSON.stringify(record.verdicts),
        designId,
      ],
    );
  });
  return recordId;
}

/** 按 designId 查询对抗记录（无记录返回 null）。 */
export async function getPageDesignAdversaryRecord(db: Db, designId: string): Promise<AdversaryRecord | null> {
  const row = db.get<PageDesignAdversaryRow>(`SELECT * FROM page_designs WHERE id = ?`, [designId]);
  if (!row) return null;
  if (!row.adversary_record_id) return null;
  return {
    enabled: row.adversary_enabled === 1,
    roundLimit: row.adversary_round_limit,
    actualRounds: row.adversary_actual_rounds,
    converged: row.adversary_converged === 1,
    degraded: row.adversary_degraded === 1,
    disputes: parseJsonOr(row.disputes, [], 'page_designs.disputes'),
    verdicts: parseJsonOr(row.verdicts, [], 'page_designs.verdicts'),
  };
}
