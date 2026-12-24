/**
 * 轮 18 · R18-C5：`DbMaintenanceService.start()/stop()` 定时器生命周期判据。
 *
 * 契约：start 后 60s 跑首轮（错开启动高峰），之后每 N 小时一轮；stop 之后
 * **不再有任何定时回调**（包括那颗 60s 的 initial timeout）。
 * 现有 `tests/db-maintenance.test.ts`（protected）只覆盖 runOnce，不覆盖启停。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { DbMaintenanceService } from '../src/services/maintenance/db-maintenance.service.js';

const HOUR = 3_600_000;
let db: Db;

beforeEach(() => {
  vi.useFakeTimers();
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
});

afterEach(() => {
  vi.useRealTimers();
  db.close();
});

function makeService(hours = 6): { svc: DbMaintenanceService; spy: ReturnType<typeof vi.spyOn> } {
  const svc = new DbMaintenanceService(db, { maintenanceIntervalHours: hours, vacuumMinFreelistPages: 999_999, log: () => undefined });
  const spy = vi.spyOn(svc, 'runOnce');
  return { svc, spy };
}

describe('R18-C5 DbMaintenanceService start/stop 定时器生命周期', () => {
  it('start 后 60s 跑首轮；之后按间隔执行；stop 之后不再触发', () => {
    const { svc, spy } = makeService(6);

    svc.start();
    vi.advanceTimersByTime(60_000);
    expect(spy).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(6 * HOUR);
    expect(spy).toHaveBeenCalledTimes(2);

    svc.stop();
    vi.advanceTimersByTime(24 * HOUR);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('start → stop 后，那颗 60s initial timeout 也必须被取消（stop 不彻底 → 红）', () => {
    const { svc, spy } = makeService(6);

    svc.start();
    svc.stop();
    vi.advanceTimersByTime(120_000);

    expect(spy).not.toHaveBeenCalled();
  });

  it('重复 start 幂等：不会叠加定时器', () => {
    const { svc, spy } = makeService(6);

    svc.start();
    svc.start();
    vi.advanceTimersByTime(60_000);

    expect(spy).toHaveBeenCalledTimes(1);
    svc.stop();
  });

  it('start → stop → start：只有新定时器生效（旧 initial 不残留）', () => {
    const { svc, spy } = makeService(6);

    svc.start();
    svc.stop();
    svc.start();
    vi.advanceTimersByTime(60_000);

    expect(spy).toHaveBeenCalledTimes(1);
    svc.stop();
  });

  it('maintenanceIntervalHours <= 0：不启动任何定时器', () => {
    const { svc, spy } = makeService(0);

    svc.start();
    vi.advanceTimersByTime(24 * HOUR);

    expect(spy).not.toHaveBeenCalled();
  });
});
