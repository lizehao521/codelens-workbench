/**
 * post-sync-verify 仓储写入护栏测试（轮 6 · R6-C14 · 裸奔#7）。
 *
 * 旧实现：saveRecord 直接 JSON.stringify 全量塞入，无 range 校验、无条目上限。
 * R6-C14：写入前校验 range ∈ {全部,已完成,未完成}（非法抛 AppError）；
 * completed + tracking 条目合计超过上限（200）抛 AppError。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { VerifyRepository } from '../src/services/post-sync-verify/report.repository.js';
import { AppError } from '../src/utils/errors.js';
import type { VerifyRecord, VerificationRecord, TrackingItem } from '../src/services/post-sync-verify/types.js';

let db: Db;
let repo: VerifyRepository;

function rec(overrides: Partial<VerifyRecord>): VerifyRecord {
  return { verifyId: 'v1', verifiedAt: '2026-12-22T00:00:00.000Z', range: '全部', completedRecords: [], trackingRecords: [], ...overrides };
}

function completed(n: number): VerificationRecord[] {
  return Array.from({ length: n }, (_, i) => ({
    编号: `r-${i}`, 结论: '待验证' as const, 时间戳: 't', 范围: '全部' as const, 备注: '无', 实证路径: 'p',
  }));
}

function tracking(n: number): TrackingItem[] {
  return Array.from({ length: n }, (_, i) => ({
    追踪编号: `D-${i}`, 当前状态: '待确认' as const, 落地前置条件: 'x', 阻塞原因: '无', 红线约束标识: '否',
  }));
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  repo = new VerifyRepository(db);
});

afterEach(() => {
  db.close();
});

describe('R6-C14 仓储写入护栏', () => {
  it('非法 range → 抛 AppError，且不落库', async () => {
    const bad = rec({ range: '部分' as VerifyRecord['range'] });
    await expect(repo.saveRecord(bad)).rejects.toThrow(AppError);
    await expect(repo.saveRecord(bad)).rejects.toThrow('range');
    expect(await repo.getRecord('v1')).toBeNull();
  });

  it('条目合计 201（completed 150 + tracking 51）→ 抛 AppError，且不落库', async () => {
    const oversized = rec({ completedRecords: completed(150), trackingRecords: tracking(51) });
    await expect(repo.saveRecord(oversized)).rejects.toThrow(AppError);
    await expect(repo.saveRecord(oversized)).rejects.toThrow('200');
    expect(await repo.getRecord('v1')).toBeNull();
  });

  it('边界：条目合计 200 → 允许写入', async () => {
    const atLimit = rec({ completedRecords: completed(150), trackingRecords: tracking(50) });
    await expect(repo.saveRecord(atLimit)).resolves.toBe('v1');
    const got = await repo.getRecord('v1');
    expect(got?.completedRecords).toHaveLength(150);
    expect(got?.trackingRecords).toHaveLength(50);
  });
});
