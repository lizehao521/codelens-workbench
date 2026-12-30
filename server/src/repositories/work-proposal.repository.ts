/**
 * WorkProposal repository —— B「自生工作提案」表的持久化面（migration 021）。
 *
 * 状态机：pending → approved / rejected（approved 之后 run 完成可回写 done）。
 * 去重由 (source, title) 唯一索引兜底（service 侧先查后插，索引是硬闸）：
 * 重复扫描插不进来，被拒的条目也不会被下一轮扫描复活。
 * 物理列 created_at / decided_at 为 snake_case，SELECT 用 AS 别名映射回 camelCase。
 */

import type { Db } from './db.js';

export type ProposalStatus = 'pending' | 'approved' | 'rejected' | 'done';

export interface WorkProposalRow {
  id: string;
  title: string;
  why: string | null;
  source: string;
  status: ProposalStatus;
  createdAt: number;
  decidedAt: number | null;
}

export interface InsertProposalInput {
  id: string;
  title: string;
  why: string | null;
  source: string;
  createdAt: number;
}

const COLUMNS = 'id, title, why, source, status, created_at AS createdAt, decided_at AS decidedAt';

export class WorkProposalRepository {
  constructor(private readonly db: Db) {}

  /** 列表；status 传 null = 不过滤。按时间倒序（新提案在前）。 */
  list(status: ProposalStatus | null = null): WorkProposalRow[] {
    if (status) {
      return this.db.all<WorkProposalRow>(
        `SELECT ${COLUMNS} FROM work_proposals WHERE status = ? ORDER BY created_at DESC, id ASC`,
        [status],
      );
    }
    return this.db.all<WorkProposalRow>(`SELECT ${COLUMNS} FROM work_proposals ORDER BY created_at DESC, id ASC`);
  }

  get(id: string): WorkProposalRow | undefined {
    return this.db.get<WorkProposalRow>(`SELECT ${COLUMNS} FROM work_proposals WHERE id = ?`, [id]);
  }

  /** 同 source + title 是否已存在（任意状态，含 rejected —— 拒绝过的不再复活）。 */
  existsBySourceTitle(source: string, title: string): boolean {
    const row = this.db.get<{ n: number }>(
      'SELECT COUNT(*) AS n FROM work_proposals WHERE source = ? AND title = ?',
      [source, title],
    );
    return (row?.n ?? 0) > 0;
  }

  /** 插入；撞唯一索引（并发扫描）时返回 undefined 而不抛，交给调用方去重计数。 */
  insertIfAbsent(input: InsertProposalInput): WorkProposalRow | undefined {
    if (this.existsBySourceTitle(input.source, input.title)) return undefined;
    try {
      this.db.run(
        `INSERT INTO work_proposals (id, title, why, source, status, created_at, decided_at)
         VALUES (?, ?, ?, ?, 'pending', ?, NULL)`,
        [input.id, input.title, input.why, input.source, input.createdAt],
      );
    } catch {
      // 唯一索引冲突 = 另一轮扫描刚插入同一条：视为「未新建」而非错误。
      return undefined;
    }
    return this.get(input.id);
  }

  /** 决策落库（approve / reject）；已是终态时不改动。 */
  decide(id: string, status: Exclude<ProposalStatus, 'pending'>, at: number): WorkProposalRow | undefined {
    this.db.run(
      `UPDATE work_proposals SET status = ?, decided_at = ? WHERE id = ? AND status = 'pending'`,
      [status, at, id],
    );
    return this.get(id);
  }

  /** approve 后后台 run 收尾回写 done（不强求，失败忽略）。 */
  markDone(id: string, at: number): void {
    this.db.run(
      `UPDATE work_proposals SET status = 'done', decided_at = COALESCE(decided_at, ?) WHERE id = ?`,
      [at, id],
    );
  }

  /** approve 发起 run 失败时回滚到 pending（否则提案会卡在已批准但没跑的状态）。 */
  reopen(id: string): WorkProposalRow | undefined {
    this.db.run(
      `UPDATE work_proposals SET status = 'pending', decided_at = NULL WHERE id = ? AND status = 'approved'`,
      [id],
    );
    return this.get(id);
  }
}
