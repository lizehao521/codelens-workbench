/**
 * Session recovery-code lifecycle (AC-05) — 独立写路径原语。
 *
 * 写路径原子性：consume + rebind 必须同事务（recoverCode）——两步若分开写，
 * 中间失败会留下「恢复码已消耗但设备未重绑」的会话锁死态（F-06）。
 * 各原语的 SQL 语义与原 SessionRepository 内联实现逐字一致。
 */

import type { Db } from '../../repositories/db.js';

export function setRecoveryCode(db: Db, id: string, codeHash: string): void {
  db.run(
    `UPDATE sessions
        SET recovery_code_hash = ?, recovery_code_used_at = NULL,
            recovery_failed_count = 0, recovery_locked_until = NULL, updated_at = ?
      WHERE id = ?`,
    [codeHash, Date.now(), id],
  );
}

/** Marks the code consumed; returns false when it was already used (race-safe). */
export function consumeRecoveryCode(db: Db, id: string): boolean {
  return db.run(
    'UPDATE sessions SET recovery_code_used_at = ?, recovery_failed_count = 0 WHERE id = ? AND recovery_code_used_at IS NULL',
    [Date.now(), id],
  ).changes === 1;
}

export function registerRecoveryFailure(db: Db, id: string, lockedUntil: number | null): void {
  db.run(
    `UPDATE sessions
        SET recovery_failed_count = recovery_failed_count + 1,
            recovery_locked_until = COALESCE(?, recovery_locked_until), updated_at = ?
      WHERE id = ?`,
    [lockedUntil, Date.now(), id],
  );
}

export function rebindDevice(db: Db, id: string, deviceTokenHash: string): void {
  db.run('UPDATE sessions SET device_token_hash = ?, updated_at = ? WHERE id = ?', [
    deviceTokenHash, Date.now(), id,
  ]);
}

/**
 * 原子消耗恢复码并重绑设备令牌：同事务，任一步失败整体回滚。
 * 已消耗（或并发竞争失败）时返回 false 且不重绑。
 */
export function recoverCode(db: Db, id: string, deviceTokenHash: string): boolean {
  return db.transaction(() => {
    if (!consumeRecoveryCode(db, id)) return false;
    rebindDevice(db, id, deviceTokenHash);
    return true;
  });
}
