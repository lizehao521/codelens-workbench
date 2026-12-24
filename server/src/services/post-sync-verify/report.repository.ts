/**
 * post-sync-verify 组件验证记录持久化仓库。
 *
 * 基于现有 SQLite 连接层（Db），操作 verify_records 表。
 * JSON 列（completed_records / tracking_records）在仓储层序列化/反序列化。
 *
 * 方法签名与 design.md §2.2.2.7 一致；底层 Db 为同步（node:sqlite），
 * 方法声明 async 以匹配接口契约。
 * 遵循 code-review/report.repository.ts 模式。
 */

import type { Db } from '../../repositories/db.js';
import { AppError } from '../../utils/errors.js';
import type { VerifyRecord, TrackingItem, VerificationRecord } from './types.js';

/** 合法 range 三值（R6-C14：写入前枚举校验）。 */
const VALID_RANGES: readonly VerifyRecord['range'][] = ['全部', '已完成', '未完成'];
/** 单条验证记录的条目上限（completed + tracking 合计，R6-C14 防无界写入）。 */
const MAX_RECORDS = 200;

/**
 * FIX(M-12): DB JSON 列损坏时降级读取——解析失败记 warn 并返回 fallback，
 * 避免验证记录查询因单列脏数据直接 500（与 code-review 仓储同口径）。
 */
function parseJsonOr<T>(raw: string, fallback: T, label: string): T {
  try {
    return JSON.parse(raw) as T;
  } catch (err) {
    console.warn(`[verify.repository] ${label} JSON 解析失败，降级返回 fallback`, err);
    return fallback;
  }
}

// ── 行类型（DB 列 → 领域对象的中间表示）──

interface VerifyRecordRow {
  id: string;
  verified_at: string;
  range: string;
  completed_records: string;
  tracking_records: string;
}

export class VerifyRepository {
  constructor(private readonly db: Db) {}

  /** 写入 verify_records 表，返回 verifyId。 */
  async saveRecord(record: VerifyRecord): Promise<string> {
    // R6-C14：range 枚举校验（此前是自由字符串，脏数据可直接穿透类型系统）
    if (!VALID_RANGES.includes(record.range)) {
      throw new AppError('VALIDATION_ERROR', `TOOL_INVALID_ARGS: 非法 range 取值: ${String(record.range)}`, 400);
    }
    // R6-C14：条目上限（无界写入会让 DB 增长不可控）
    const total = record.completedRecords.length + record.trackingRecords.length;
    if (total > MAX_RECORDS) {
      throw new AppError('VALIDATION_ERROR', `TOOL_INVALID_ARGS: 验证记录条目数 ${total} 超过上限 ${MAX_RECORDS}`, 400);
    }
    this.db.run(
      `INSERT INTO verify_records
         (id, verified_at, range, completed_records, tracking_records)
       VALUES (?, ?, ?, ?, ?)`,
      [
        record.verifyId,
        record.verifiedAt,
        record.range,
        JSON.stringify(record.completedRecords),
        JSON.stringify(record.trackingRecords),
      ],
    );
    return record.verifyId;
  }

  /** 按 verifyId 查询，反序列化 completed_records / tracking_records JSON 列。 */
  async getRecord(verifyId: string): Promise<VerifyRecord | null> {
    const row = this.db.get<VerifyRecordRow>(`SELECT * FROM verify_records WHERE id = ?`, [verifyId]);
    if (!row) return null;
    return {
      verifyId: row.id,
      verifiedAt: row.verified_at,
      range: row.range as VerifyRecord['range'],
      completedRecords: parseJsonOr<VerificationRecord[]>(row.completed_records, [], 'verify_records.completed_records'),
      trackingRecords: parseJsonOr<TrackingItem[]>(row.tracking_records, [], 'verify_records.tracking_records'),
    };
  }
}