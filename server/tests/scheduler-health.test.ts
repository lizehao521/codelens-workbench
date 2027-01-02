/**
 * attribution=human
 * 调度器健康 + 开关口径判据：连续失败计数 / 熔断标记 / env-DB 优先级（红→绿已随实现同步）。
 */
import { describe, expect, it } from 'vitest';
import { countConsecutiveFailures, evaluateHealth } from '../src/services/rsi/scheduler-health.js';
import { resolveSchedulerGate } from '../src/config/scheduler-config.js';

describe('scheduler health：连续失败与熔断', () => {
  it('空表 = 0 次连败、不熔断', () => {
    expect(countConsecutiveFailures([])).toBe(0);
    expect(evaluateHealth([], 3)).toEqual({ consecutiveFailures: 0, tripped: false, maxConsecFailures: 3 });
  });

  it('连败 2 次（上限 3）不熔断', () => {
    expect(evaluateHealth([{ ok: 0 }, { ok: 0 }, { ok: 1 }], 3)).toEqual({
      consecutiveFailures: 2, tripped: false, maxConsecFailures: 3,
    });
  });

  it('连败 3 次熔断，但只报 tripped（cron 不自动停）', () => {
    expect(evaluateHealth([{ ok: 0 }, { ok: 0 }, { ok: 0 }, { ok: 1 }], 3)).toEqual({
      consecutiveFailures: 3, tripped: true, maxConsecFailures: 3,
    });
  });

  it('最近一次成功即清零', () => {
    expect(evaluateHealth([{ ok: 1 }, { ok: 0 }, { ok: 0 }], 3).consecutiveFailures).toBe(0);
  });

  it('maxConsecFailures 非法值回落 3', () => {
    expect(evaluateHealth([{ ok: 0 }], 0).maxConsecFailures).toBe(3);
  });
});

describe('scheduler gate：env 与 DB 的优先级', () => {
  it('env 显式 false = kill-switch，status 报 env-off', () => {
    expect(resolveSchedulerGate({ dbEnabled: true, envEnabled: 'false', started: false })).toEqual({
      started: false, effectiveEnabled: false, disabledReason: 'env-off',
    });
  });

  it('DB 关掉时报 db-disabled（不再静默）', () => {
    expect(resolveSchedulerGate({ dbEnabled: false, started: false })).toEqual({
      started: false, effectiveEnabled: false, disabledReason: 'db-disabled',
    });
  });

  it('都没关 = 生效且无禁用原因', () => {
    expect(resolveSchedulerGate({ dbEnabled: true, envEnabled: 'true', started: true })).toEqual({
      started: true, effectiveEnabled: true, disabledReason: null,
    });
  });

  it('无 DB 行（undefined）时默认开', () => {
    expect(resolveSchedulerGate({ started: true }).effectiveEnabled).toBe(true);
  });
});
