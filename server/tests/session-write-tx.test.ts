/**
 * 批次 1.3 写路径事务化（F-06）回归网：
 *   a) createWithRecoveryCode 单条 INSERT（真实 id 加盐，无占位哈希 + 二次 UPDATE）
 *   b) recoverCode consume+rebind 同事务（含故障注入回滚）
 *   c) patch model 与 degraded 复位合并在同一条 UPDATE
 *   d) RecoveryService.recover 走原子路径（第 2 条 UPDATE 注入失败 → 可重试）
 */

import { afterEach, describe, expect, it } from 'vitest';
import { createDb, type Db, type SqlParams } from '../src/repositories/db.js';
import { bootstrapSchema } from '../src/repositories/db-bootstrap.js';
import { SessionRepository } from '../src/services/memory/session.repository.js';
import { RecoveryService, recoveryCodeHash } from '../src/services/recovery.service.js';
import { sha256Hex } from '../src/utils/hash.js';

const openDbs: Db[] = [];

function freshDb(): Db {
  const db = createDb(':memory:');
  bootstrapSchema(db);
  openDbs.push(db);
  return db;
}

afterEach(() => {
  for (const db of openDbs) {
    try {
      db.close();
    } catch {
      /* already closed */
    }
  }
  openDbs.length = 0;
});

/** 包装 Db：透传所有调用到真实库，可选在每次 run 前观察/注入故障。 */
function wrapDb(base: Db, onRun?: (sql: string, params?: SqlParams) => void): Db {
  return {
    raw: base.raw,
    exec(sql: string): void {
      base.exec(sql);
    },
    run(sql: string, params?: SqlParams) {
      onRun?.(sql, params);
      return base.run(sql, params);
    },
    get<T>(sql: string, params?: SqlParams): T | undefined {
      return base.get<T>(sql, params);
    },
    all<T>(sql: string, params?: SqlParams): T[] {
      return base.all<T>(sql, params);
    },
    transaction<T>(fn: () => T): T {
      return base.transaction(fn);
    },
    close(): void {
      base.close();
    },
  };
}

const isUpdate = (sql: string): boolean => sql.trimStart().startsWith('UPDATE sessions');

describe('createWithRecoveryCode · 单条 INSERT 原子写入', () => {
  it('只发 1 条 INSERT 且 0 条 UPDATE，哈希按真实 session id 加盐，RecoveryService 可端到端恢复', () => {
    const base = freshDb();
    const inserts: string[] = [];
    const updates: string[] = [];
    const wrapped = wrapDb(base, (sql) => {
      if (sql.includes('INSERT INTO sessions')) inserts.push(sql);
      if (isUpdate(sql)) updates.push(sql);
    });
    const repo = new SessionRepository(wrapped);
    const code = 'ABCDEFGH';

    const row = repo.createWithRecoveryCode(
      { provider: 'openai', model: 'gpt-4o-mini', deviceTokenHash: sha256Hex('dt_seed') },
      (id) => recoveryCodeHash(code, id),
    );

    expect(inserts).toHaveLength(1);
    // 反证：若退回「占位 INSERT + setRecoveryCode 二次 UPDATE」，这里会变成 1 条 UPDATE 并判红。
    expect(updates).toHaveLength(0);
    // 真实 id 加盐，而不是空盐占位哈希
    expect(row.recovery_code_hash).toBe(recoveryCodeHash(code, row.id));
    expect(row.recovery_code_hash).not.toBe(recoveryCodeHash(code, ''));
    const persisted = repo.get(row.id)!;
    expect(persisted.recovery_code_hash).toBe(recoveryCodeHash(code, row.id));

    // 端到端：恢复码能真正恢复该会话（证明不再是「空盐占位且永不修复」）
    const recovered = new RecoveryService(repo).recover(code);
    expect(recovered.sessionId).toBe(row.id);
    expect(recovered.deviceToken).toMatch(/^dt_/);
  });
});

describe('recoverCode · consume + rebind 同事务', () => {
  const CODE = 'HJKLMNPQ';
  const OLD_HASH = sha256Hex('dt_old');

  function seed(repo: SessionRepository) {
    return repo.createWithRecoveryCode(
      { provider: 'openai', model: 'm', deviceTokenHash: OLD_HASH },
      (id) => recoveryCodeHash(CODE, id),
    );
  }

  it('成功路径：recovery_code_used_at 置位且 device_token_hash 变为新哈希', () => {
    const base = freshDb();
    const repo = new SessionRepository(base);
    const row = seed(repo);
    expect(repo.get(row.id)!.recovery_code_used_at).toBeNull();

    expect(repo.recoverCode(row.id, 'new-device-hash')).toBe(true);

    const after = repo.get(row.id)!;
    expect(after.recovery_code_used_at).not.toBeNull();
    expect(after.device_token_hash).toBe('new-device-hash');
  });

  it('重放返回 false，且设备哈希与 used_at 不被改写', () => {
    const base = freshDb();
    const repo = new SessionRepository(base);
    const row = seed(repo);
    expect(repo.recoverCode(row.id, 'first-hash')).toBe(true);
    const afterFirst = repo.get(row.id)!;

    expect(repo.recoverCode(row.id, 'attacker-hash')).toBe(false);

    const afterReplay = repo.get(row.id)!;
    expect(afterReplay.device_token_hash).toBe('first-hash');
    expect(afterReplay.recovery_code_used_at).toBe(afterFirst.recovery_code_used_at);
  });

  it('故障注入：rebind 抛错 → 整体回滚，used_at 仍为 NULL（不会锁死会话）', () => {
    const base = freshDb();
    const repoBase = new SessionRepository(base);
    const row = seed(repoBase);
    const wrapped = wrapDb(base, (sql) => {
      if (sql.includes('UPDATE sessions SET device_token_hash')) {
        throw new Error('injected rebind failure');
      }
    });
    const repo = new SessionRepository(wrapped);

    expect(() => repo.recoverCode(row.id, 'new-device-hash')).toThrow('injected rebind failure');

    const after = repoBase.get(row.id)!;
    expect(after.recovery_code_used_at).toBeNull();
    expect(after.device_token_hash).toBe(OLD_HASH);
    // 回滚后恢复码仍可用（不存在「已消耗但未重绑」的锁死态）
    expect(repoBase.recoverCode(row.id, 'new-device-hash')).toBe(true);
  });
});

describe('patch · model 变更与 degraded 复位合并为同一条 UPDATE', () => {
  it('patch model：仅 1 条 UPDATE，degraded 归零且 model 更新', () => {
    const base = freshDb();
    const repoBase = new SessionRepository(base);
    const row = repoBase.create({ provider: 'openai', model: 'old-model', deviceTokenHash: sha256Hex('dt_p1') });
    repoBase.setDegraded(row.id, true);
    expect(repoBase.get(row.id)!.degraded).toBe(1);

    let updates = 0;
    const wrapped = wrapDb(base, (sql) => {
      if (isUpdate(sql)) updates += 1;
    });
    const repo = new SessionRepository(wrapped);
    const updated = repo.patch(row.id, { model: 'new-model' });

    expect(updates).toBe(1);
    expect(updated!.model).toBe('new-model');
    expect(updated!.degraded).toBe(0);
    const persisted = repo.get(row.id)!;
    expect(persisted.model).toBe('new-model');
    expect(persisted.degraded).toBe(0);
  });

  it('只改 title 的 patch 不误清 degraded', () => {
    const base = freshDb();
    const repo = new SessionRepository(base);
    const row = repo.create({ provider: 'openai', model: 'm', deviceTokenHash: sha256Hex('dt_p2') });
    repo.setDegraded(row.id, true);

    const updated = repo.patch(row.id, { title: 'renamed' });

    expect(updated!.title).toBe('renamed');
    expect(updated!.degraded).toBe(1);
    expect(repo.get(row.id)!.degraded).toBe(1);
  });
});

describe('RecoveryService.recover · 走原子路径', () => {
  it('第 2 条 UPDATE（rebind）注入失败：recover 抛错但未消耗，原码仍可恢复', () => {
    const base = freshDb();
    const repoBase = new SessionRepository(base);
    const code = 'NPQRSTUV';
    const origHash = sha256Hex('dt_orig');
    const row = repoBase.createWithRecoveryCode(
      { provider: 'openai', model: 'm', deviceTokenHash: origHash },
      (id) => recoveryCodeHash(code, id),
    );

    let updates = 0;
    const wrapped = wrapDb(base, (sql) => {
      if (isUpdate(sql)) {
        updates += 1;
        if (updates === 2) throw new Error('injected 2nd update failure');
      }
    });
    const recovery = new RecoveryService(new SessionRepository(wrapped));

    expect(() => recovery.recover(code)).toThrow('injected 2nd update failure');
    expect(updates).toBe(2); // 第 1 条 consume、第 2 条 rebind（失败点）

    const mid = repoBase.get(row.id)!;
    expect(mid.recovery_code_used_at).toBeNull();
    expect(mid.device_token_hash).toBe(origHash);

    // 故障路径不消耗恢复码：移除故障后同一恢复码仍能成功恢复
    const recovered = new RecoveryService(repoBase).recover(code);
    expect(recovered.sessionId).toBe(row.id);
  });
});
