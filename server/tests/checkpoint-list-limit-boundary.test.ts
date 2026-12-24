/**
 * R40-C2（承接 R39-Q2）· CheckpointRepository.list 的 limit NaN 边界。
 *
 * 诊断（轮 39 · repositories LIMIT 面）：
 *   `list(sessionId?, limit = 200)` 的 `Math.min(Math.max(Math.trunc(limit), 1), 200)` 链
 *   在 NaN 上传播（Math.trunc(NaN)=NaN → Math.max(NaN,1)=NaN → Math.min(NaN,200)=NaN），
 *   把 NaN 直接绑给 SQLite 的 `LIMIT ?` → `datatype mismatch` 抛错。
 *   当前生产调用方 `CheckpointService.list` 不传 limit → 潜在不可达；但仓储是
 *   「内部防御」面（与 R38-C1 的 `RunStateService.list` 的 `safeLimit` 同口径）：
 *   第二个调用方（分页端点 / 批量清理）传一个 NaN 就能把只读面打成 500。
 *
 * 判据：
 *   1) limit=NaN → 不抛错，回落默认 200（全量 4 条）；
 *   2) 带 sessionId + NaN → 同口径（只返回该会话 3 条）；
 *   3) 非有限（Infinity）→ 回落默认 200（旧口径一致）；
 *   4) 有限小数 → 截断（2.5 → 2）；
 *   5) 负值 → 夹到下界 1（旧口径不变）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { CheckpointRepository } from '../src/repositories/checkpoint.repository.js';

let db: Db;
let repo: CheckpointRepository;

function seed(n: number): void {
  for (let i = 0; i < n; i += 1) {
    repo.insert({
      id: `cp_${i}`,
      sessionId: 'se_limit_a',
      label: `l${i}`,
      root: '/ws',
      fileCount: 0,
      totalBytes: 0,
      manifestJson: '[]',
      createdAt: 1000 + i,
    });
  }
  repo.insert({
    id: 'cp_other',
    sessionId: 'se_limit_b',
    label: 'other',
    root: '/ws',
    fileCount: 0,
    totalBytes: 0,
    manifestJson: '[]',
    createdAt: 2000,
  });
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  repo = new CheckpointRepository(db);
  seed(3);
});

afterEach(() => {
  db.close();
});

describe('CheckpointRepository.list · limit 边界（R40-C2 / 承接 R39-Q2）', () => {
  it('limit=NaN → 不抛错，回落默认 200（返回全部 4 条）', () => {
    expect(() => repo.list(undefined, Number.NaN)).not.toThrow();
    expect(repo.list(undefined, Number.NaN)).toHaveLength(4);
  });

  it('带 sessionId + NaN → 同口径（只返回该会话 3 条）', () => {
    expect(repo.list('se_limit_a', Number.NaN)).toHaveLength(3);
  });

  it('非有限（Infinity）→ 回落默认 200（旧口径一致）', () => {
    expect(repo.list(undefined, Number.POSITIVE_INFINITY)).toHaveLength(4);
  });

  it('有限小数 → 截断（2.5 → 2）', () => {
    expect(repo.list(undefined, 2.5)).toHaveLength(2);
  });

  it('负值 → 夹到下界 1（旧口径不变）', () => {
    expect(repo.list(undefined, -1)).toHaveLength(1);
  });
});
