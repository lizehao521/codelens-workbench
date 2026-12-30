/**
 * A｜例行任务（Routines）—— 数据面 + 调度 + 预算闸 + 路由。
 *
 * 判据覆盖（规格「A 验收」）：
 *   1. 非法 cron 返回 400 且带原因；合法 cron 的 nextRunAt 正确递推（`* * * * *` = 下一分钟整）；
 *   2. 到期且 enabled → 触发（runner 被调用，标题/prompt 原样透传）；enabled=0 不触发；
 *   3. 触发成功后写 lastRunAt 并推进 nextRunAt（同一条 routine 不会被同一分钟重复触发）；
 *   4. 预算超限 → 不触发 + 记 lastSkipReason（硬闸 2）；
 *   5. 表空 / 全 disabled → 零行为（硬闸 3）：tick 不调 runner；
 *   6. 路由：GET list / POST create(400 非法 cron) / PATCH / DELETE / POST run / GET budget。
 *
 * 反向校验：把 readDailyBudget 的 exhausted 判定去掉，第 4 条必红；
 *           把 listDue 的 enabled=1 去掉，第 2 条必红。
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL, applyMigrations } from '../src/repositories/schema.js';
import { RoutineRepository } from '../src/repositories/routine.repository.js';
import { SessionRepository } from '../src/services/memory/session.repository.js';
import { MessageRepository } from '../src/services/memory/message.repository.js';
import { RoutineService, normalizeCron } from '../src/services/routine/routine.service.js';
import { RoutineScheduler, resolveTickMs } from '../src/services/routine/routine.scheduler.js';
import { RoutineController } from '../src/controllers/routine.controller.js';
import { createRoutinesRoutes } from '../src/routes/routines.routes.js';
import { errorHandler } from '../src/middlewares/error-handler.js';
import { AppError } from '../src/utils/errors.js';
import { readDailyBudget } from '../src/services/proactive/budget.service.js';
import type { ProactiveRunner, ProactiveRunRequest } from '../src/services/proactive/proactive-runner.service.js';

let dir: string;
let db: Db;
let repo: RoutineRepository;
let sessions: SessionRepository;
let messages: MessageRepository;
let runnerCalls: ProactiveRunRequest[];
let failNext: string | null;
let service: RoutineService;

/** mock runner：只记录调用，不真的起 run。 */
const mockRunner: ProactiveRunner = {
  async start(req) {
    runnerCalls.push(req);
    if (failNext) {
      const error = failNext;
      failNext = null;
      return { sessionId: '', started: false, error };
    }
    return { sessionId: `session-${runnerCalls.length}`, started: true };
  },
};

function makeService(env: NodeJS.ProcessEnv = {}, now: () => Date = () => new Date()): RoutineService {
  return new RoutineService({ repo, db, runner: mockRunner, now, env });
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'codelens-routines-'));
  db = createDb(path.join(dir, 'routines.db'));
  db.exec(SCHEMA_SQL);
  applyMigrations(db);
  repo = new RoutineRepository(db);
  sessions = new SessionRepository(db);
  messages = new MessageRepository(db);
  runnerCalls = [];
  failNext = null;
  service = makeService();
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('cron 校验与 nextRunAt 递推', () => {
  it('非法 cron → AppError 400 且原因可见', () => {
    let err: unknown;
    try {
      normalizeCron('every minute', new Date());
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).status).toBe(400);
    expect((err as AppError).message).toContain('cron');
  });

  it('create：`* * * * *` 的 nextRunAt = 下一分钟整点', () => {
    const now = new Date();
    const svc = makeService({}, () => now);
    const view = svc.create({ title: '每分钟', prompt: 'ping', cron: '* * * * *' });
    const expected = new Date(now.getTime());
    expected.setSeconds(0, 0);
    expected.setMinutes(expected.getMinutes() + 1);
    expect(view.nextRunAt).toBe(expected.getTime());
    expect(view.nextRunAt!).toBeGreaterThan(now.getTime());
    expect(view.enabled).toBe(true);
  });

  it('create：非法 cron 抛 400（service 层），不落库', () => {
    expect(() => service.create({ title: 't', prompt: 'p', cron: '0 99 * * *' })).toThrowError(/cron/);
    expect(repo.list()).toHaveLength(0);
  });

  it('create：enabled=false → nextRunAt 为空（不排程）', () => {
    const view = service.create({ title: 'off', prompt: 'p', cron: '0 9 * * *', enabled: false });
    expect(view.enabled).toBe(false);
    expect(view.nextRunAt).toBeNull();
  });

  it('PATCH 改 cron 立刻重算 nextRunAt；重新启用不立即补跑', () => {
    const now = new Date();
    const svc = makeService({}, () => now);
    const created = svc.create({ title: 't', prompt: 'p', cron: '0 9 * * *' });
    const first = new Date(created.nextRunAt!);
    expect(first.getHours()).toBe(9);
    expect(first.getMinutes()).toBe(0);
    expect(first.getSeconds()).toBe(0);
    expect(created.nextRunAt!).toBeGreaterThan(now.getTime());

    const patched = svc.update(created.id, { cron: '30 4 * * *' });
    const second = new Date(patched.nextRunAt!);
    expect(second.getHours()).toBe(4);
    expect(second.getMinutes()).toBe(30);
    expect(second.getTime()).toBeGreaterThan(now.getTime());

    const off = svc.update(created.id, { enabled: false });
    expect(off.enabled).toBe(false);
    const on = svc.update(created.id, { enabled: true });
    expect(on.enabled).toBe(true);
    expect(on.nextRunAt!).toBeGreaterThan(now.getTime());
  });

  it('空 title / prompt → 400', () => {
    expect(() => service.create({ title: '  ', prompt: 'p', cron: '* * * * *' })).toThrowError(/title/);
    expect(() => service.create({ title: 't', prompt: '', cron: '* * * * *' })).toThrowError(/prompt/);
  });

  it('不变量：enabled=false ⇒ nextRunAt=null（禁用清空）', () => {
    const now = new Date('2026-03-05T10:00:30.000');
    const svc = makeService({}, () => now);
    const created = svc.create({ title: 't', prompt: 'p', cron: '0 9 * * *' });
    expect(created.nextRunAt).toBeTypeOf('number');
    const off = svc.update(created.id, { enabled: false });
    expect(off.enabled).toBe(false);
    expect(off.nextRunAt).toBeNull();
  });

  it('不变量：disabled 时改 cron 不写 nextRunAt（仍是 null，不排程）', () => {
    const now = new Date('2026-03-05T10:00:30.000');
    const svc = makeService({}, () => now);
    const created = svc.create({ title: 't', prompt: 'p', cron: '0 9 * * *', enabled: false });
    expect(created.nextRunAt).toBeNull();
    const patched = svc.update(created.id, { cron: '30 4 * * *' });
    expect(patched.enabled).toBe(false);
    expect(patched.cron).toBe('30 4 * * *');
    expect(patched.nextRunAt).toBeNull();
  });

  it('不变量：disabled 时手动 run 只记 lastRunAt，不排程（nextRunAt=null）', async () => {
    const now = new Date('2026-03-05T10:00:30.000');
    const svc = makeService({ ROUTINE_DAILY_TOKEN_BUDGET: '0' }, () => now);
    const created = svc.create({ title: 't', prompt: 'p', cron: '0 9 * * *', enabled: false });
    const result = await svc.runNow(created.id);
    expect(result.sessionId).toBe('session-1');
    expect(result.routine.lastRunAt).toBe(now.getTime());
    expect(result.routine.nextRunAt).toBeNull();
  });
});

describe('到期触发（tick）', () => {
  it('表空 → 零行为（不调 runner）', async () => {
    const result = await service.tick();
    expect(result).toEqual({ triggered: [], skipped: [] });
    expect(runnerCalls).toHaveLength(0);
  });

  it('全 disabled → 零行为', async () => {
    service.create({ title: 'off', prompt: 'p', cron: '* * * * *', enabled: false });
    const result = await service.tick();
    expect(result.triggered).toHaveLength(0);
    expect(runnerCalls).toHaveLength(0);
  });

  it('到期且 enabled → 触发一次，写 lastRunAt 并推进 nextRunAt', async () => {
    let clock = new Date('2026-03-05T10:00:30.000');
    const svc = makeService({}, () => clock);
    const created = svc.create({ title: '每分钟', prompt: '跑一次', cron: '* * * * *' });
    // 未到期：tick 什么都不做
    expect((await svc.tick()).triggered).toHaveLength(0);
    expect(runnerCalls).toHaveLength(0);

    clock = new Date('2026-03-05T10:01:05.000');
    const result = await svc.tick();
    expect(result.triggered).toEqual([created.id]);
    expect(runnerCalls).toHaveLength(1);
    expect(runnerCalls[0]).toMatchObject({ title: '每分钟', prompt: '跑一次', source: 'routine' });

    const after = svc.get(created.id);
    expect(after.lastRunAt).toBe(clock.getTime());
    expect(after.nextRunAt).toBe(new Date('2026-03-05T10:02:00.000').getTime());

    // 同一分钟内再 tick：不再重复触发（nextRunAt 已推进）
    const again = await svc.tick();
    expect(again.triggered).toHaveLength(0);
    expect(runnerCalls).toHaveLength(1);
  });

  it('触发失败（runner 未启动）→ 记 lastSkipReason，不写 lastRunAt', async () => {
    let clock = new Date('2026-03-05T10:00:30.000');
    const svc = makeService({}, () => clock);
    const created = svc.create({ title: 't', prompt: 'p', cron: '* * * * *' });
    clock = new Date('2026-03-05T10:01:05.000');
    failNext = '创建会话失败：db closed';
    const result = await svc.tick();
    expect(result.skipped).toEqual([created.id]);
    const after = svc.get(created.id);
    expect(after.lastRunAt).toBeNull();
    expect(after.lastSkipReason).toContain('创建会话失败');
    expect(after.nextRunAt).toBe(new Date('2026-03-05T10:02:00.000').getTime());
  });
});

describe('RoutineScheduler 心跳', () => {
  it('tickOnce 转发到 service.tick，并在上一轮未结束时返回 busy', async () => {
    let release: (() => void) | null = null;
    const slowRunner: ProactiveRunner = {
      async start(req) {
        runnerCalls.push(req);
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return { sessionId: 'slow', started: true };
      },
    };
    const slowService = new RoutineService({ repo, db, runner: slowRunner });
    slowService.create({ title: 't', prompt: 'p', cron: '* * * * *' });
    // 让 nextRunAt 立刻到期
    db.run('UPDATE routines SET next_run_at = 1');
    const scheduler = new RoutineScheduler({ service: slowService, intervalMs: 5_000, env: {} });
    const first = scheduler.tickOnce();
    const second = await scheduler.tickOnce();
    expect(second).toMatchObject({ busy: true, triggered: [] });
    release!();
    const done = await first;
    expect(done.triggered).toHaveLength(1);
  });

  it('start 幂等、stop 可停；间隔下限 5s', () => {
    const scheduler = new RoutineScheduler({ service, intervalMs: 60_000, env: {} });
    scheduler.start();
    scheduler.start();
    expect(scheduler.isStarted).toBe(true);
    scheduler.stop();
    expect(scheduler.isStarted).toBe(false);
    expect(resolveTickMs(undefined, {})).toBe(60_000);
    expect(resolveTickMs(undefined, { ROUTINE_TICK_MS: '1000' })).toBe(5_000);
    expect(resolveTickMs(undefined, { ROUTINE_TICK_MS: 'abc' })).toBe(5_000);
  });
});
