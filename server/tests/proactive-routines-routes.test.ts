/**
 * A｜例行任务：预算闸 + /api/v1/routines 路由（从 proactive-routines.test.ts 拆出，守 300 行棘轮）。
 * 判据见各 describe 的用例名；setup 与主文件同构（独立临时库，互不影响）。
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
import { dailyTokenBudgetLimit, readDailyBudget } from '../src/services/proactive/budget.service.js';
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

describe('预算闸（硬闸 2）', () => {
  it('当天用量 ≥ 上限 → 不触发 + 记 lastSkipReason', async () => {
    const svc = makeService({ ROUTINE_DAILY_TOKEN_BUDGET: '100' });
    const created = svc.create({ title: 't', prompt: 'p', cron: '* * * * *' });
    db.run('UPDATE routines SET next_run_at = 1'); // 强制到期（真实时钟下 nextRunAt 在下一分钟）
    // 造出当天 120 token 的用量
    const session = sessions.create({ provider: 'openai', model: 'gpt-4o-mini' });
    messages.insert({ sessionId: session.id, role: 'assistant', content: 'x', tokens: 120 });

    const result = await svc.tick();
    expect(result.triggered).toHaveLength(0);
    expect(result.skipped).toEqual([created.id]);
    expect(runnerCalls).toHaveLength(0);
    const after = svc.get(created.id);
    expect(after.lastSkipReason).toContain('预算');
    expect(after.lastRunAt).toBeNull();
  });

  it('上限 0 = 不限（有用量也照常触发）', async () => {
    const svc = makeService({ ROUTINE_DAILY_TOKEN_BUDGET: '0' });
    svc.create({ title: 't', prompt: 'p', cron: '* * * * *' });
    db.run('UPDATE routines SET next_run_at = 1');
    const session = sessions.create({ provider: 'openai', model: 'gpt-4o-mini' });
    messages.insert({ sessionId: session.id, role: 'assistant', content: 'x', tokens: 999_999 });
    const result = await svc.tick();
    expect(result.triggered).toHaveLength(1);
    expect(runnerCalls).toHaveLength(1);
  });

  it('默认上限 50000，且只统计当天', () => {
    const now = new Date();
    const session = sessions.create({ provider: 'openai', model: 'gpt-4o-mini' });
    messages.insert({ sessionId: session.id, role: 'assistant', content: 'today', tokens: 1000 });
    const today = readDailyBudget(db, now, {});
    expect(today.limit).toBe(50_000);
    expect(today.used).toBe(1000);
    expect(today.exhausted).toBe(false);
    expect(today.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // 次日 00:00:01 起算：今天的用量不再计入（跨日自动重置）
    const tomorrow = new Date(now.getTime());
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(0, 0, 1, 0);
    const next = readDailyBudget(db, tomorrow, {});
    expect(next.used).toBe(0);
    expect(next.day).not.toBe(today.day);
  });

  it('边界：used === limit 即耗尽（>=，不是 >）；remaining 归零', () => {
    const now = new Date();
    const session = sessions.create({ provider: 'openai', model: 'gpt-4o-mini' });
    messages.insert({ sessionId: session.id, role: 'assistant', content: 'edge', tokens: 100 });
    const budget = readDailyBudget(db, now, { ROUTINE_DAILY_TOKEN_BUDGET: '100' });
    expect(budget.used).toBe(100);
    expect(budget.exhausted).toBe(true);
    expect(budget.remaining).toBe(0);
  });

  it('env 非法（abc / 负数）→ 回落默认 50000；小数上限取整', () => {
    expect(dailyTokenBudgetLimit({ ROUTINE_DAILY_TOKEN_BUDGET: 'abc' })).toBe(50_000);
    expect(dailyTokenBudgetLimit({ ROUTINE_DAILY_TOKEN_BUDGET: '-5' })).toBe(50_000);
    expect(dailyTokenBudgetLimit({ ROUTINE_DAILY_TOKEN_BUDGET: '100.9' })).toBe(100);
    expect(dailyTokenBudgetLimit({})).toBe(50_000);
  });

  it('手动 run：预算超限 → 429 BUDGET_EXCEEDED 且不调 runner', async () => {
    const svc = makeService({ ROUTINE_DAILY_TOKEN_BUDGET: '10' });
    const created = svc.create({ title: 't', prompt: 'p', cron: '* * * * *' });
    const session = sessions.create({ provider: 'openai', model: 'gpt-4o-mini' });
    messages.insert({ sessionId: session.id, role: 'assistant', content: 'x', tokens: 50 });
    await expect(svc.runNow(created.id)).rejects.toMatchObject({ status: 429, code: 'BUDGET_EXCEEDED' });
    expect(runnerCalls).toHaveLength(0);
  });

  it('手动 run 成功 → 返回 sessionId 并推进 nextRunAt', async () => {
    const svc = makeService({ ROUTINE_DAILY_TOKEN_BUDGET: '0' });
    const created = svc.create({ title: 't', prompt: 'p', cron: '* * * * *' });
    const before = Date.now();
    const result = await svc.runNow(created.id);
    expect(result.sessionId).toBe('session-1');
    expect(result.routine.lastRunAt).toBeGreaterThanOrEqual(before);
    expect(result.routine.nextRunAt!).toBeGreaterThan(result.routine.lastRunAt!);
  });
});

describe('/api/v1/routines 路由', () => {
  function app(): express.Express {
    const e = express();
    e.use(express.json());
    e.use('/api/v1', createRoutinesRoutes(new RoutineController(service)));
    e.use(errorHandler);
    return e;
  }

  it('POST 非法 cron → 400 且带原因；合法 → 201', async () => {
    const bad = await request(app())
      .post('/api/v1/routines')
      .send({ title: 't', prompt: 'p', cron: 'not a cron' });
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.body)).toContain('cron');

    const ok = await request(app())
      .post('/api/v1/routines')
      .send({ title: '每分钟', prompt: 'ping', cron: '* * * * *' });
    expect(ok.status).toBe(201);
    expect(ok.body.routine.cron).toBe('* * * * *');
    expect(ok.body.routine.nextRunAt).toBeTypeOf('number');
  });

  it('GET list / PATCH enabled / DELETE / POST run', async () => {
    const created = await request(app())
      .post('/api/v1/routines')
      .send({ title: 't', prompt: 'p', cron: '0 9 * * *' });
    const id = created.body.routine.id as string;

    const list = await request(app()).get('/api/v1/routines');
    expect(list.body.items).toHaveLength(1);

    const patched = await request(app()).patch(`/api/v1/routines/${id}`).send({ enabled: false });
    expect(patched.status).toBe(200);
    expect(patched.body.routine.enabled).toBe(false);

    const run = await request(app()).post(`/api/v1/routines/${id}/run`).send({});
    expect(run.status).toBe(200);
    expect(run.body.sessionId).toBe('session-1');

    const del = await request(app()).delete(`/api/v1/routines/${id}`);
    expect(del.status).toBe(204);
    const after = await request(app()).get('/api/v1/routines');
    expect(after.body.items).toHaveLength(0);
  });

  it('GET /routines/budget 返回 {used, limit, day}，且不被 :id 吃掉', async () => {
    const res = await request(app()).get('/api/v1/routines/budget');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ used: 0, limit: 50_000 });
    expect(res.body.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('PATCH / DELETE 不存在的 id → 404', async () => {
    const patched = await request(app()).patch('/api/v1/routines/nope').send({ enabled: true });
    expect(patched.status).toBe(404);
    const del = await request(app()).delete('/api/v1/routines/nope');
    expect(del.status).toBe(404);
  });
});
