/**
 * B｜工作提案：预算闸 + 路由 + 内建 routine/runner 装配
 * （从 proactive-proposals.test.ts 拆出，守 300 行棘轮；setup 与主文件同构）。
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL, applyMigrations } from '../src/repositories/schema.js';
import { WorkProposalRepository } from '../src/repositories/work-proposal.repository.js';
import { RoutineRepository } from '../src/repositories/routine.repository.js';
import { MessageRepository } from '../src/services/memory/message.repository.js';
import { SessionRepository } from '../src/services/memory/session.repository.js';
import { WorkProposalService, scanBacklog } from '../src/services/work/work-proposal.service.js';
import { RoutineService } from '../src/services/routine/routine.service.js';
import { seedBuiltinScanRoutine } from '../src/services/proactive/proactive-wiring.js';
import { WorkProposalController } from '../src/controllers/work-proposal.controller.js';
import { createProposalsRoutes } from '../src/routes/proposals.routes.js';
import { errorHandler } from '../src/middlewares/error-handler.js';
import { ProactiveAgentRunner } from '../src/services/proactive/proactive-runner.service.js';
import type { ProactiveRunner, ProactiveRunRequest } from '../src/services/proactive/proactive-runner.service.js';

let dir: string;
let db: Db;
let repo: WorkProposalRepository;
let sessions: SessionRepository;
let messages: MessageRepository;
let backlogPath: string;
let runnerCalls: ProactiveRunRequest[];
let failNextStart: string | null;
let service: WorkProposalService;

const mockRunner: ProactiveRunner = {
  async start(req) {
    runnerCalls.push(req);
    if (failNextStart) {
      const error = failNextStart;
      failNextStart = null;
      return { sessionId: '', started: false, error };
    }
    return { sessionId: `session-${runnerCalls.length}`, started: true };
  },
};

function writeBacklog(entries: unknown[]): void {
  writeFileSync(backlogPath, JSON.stringify({ entries }, null, 2), 'utf8');
}

function openBacklogEntry(id: string, status: string, symptom = '工具 fs.write 被安全网关拒绝'): unknown {
  return {
    id,
    status,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    defects: [{ id: `${id}-d1`, source: 'rejected_tool', severity: 'low', symptom, location: 'fs.write' }],
  };
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'codelens-proposals-'));
  db = createDb(path.join(dir, 'proposals.db'));
  db.exec(SCHEMA_SQL);
  applyMigrations(db);
  repo = new WorkProposalRepository(db);
  sessions = new SessionRepository(db);
  messages = new MessageRepository(db);
  backlogPath = path.join(dir, 'backlog.json');
  runnerCalls = [];
  failNextStart = null;
  service = new WorkProposalService({ repo, db, runner: mockRunner, backlogPath, env: {} });
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('预算闸（硬闸 2：与 A 共用 ROUTINE_DAILY_TOKEN_BUDGET）', () => {
  it('超限 → approve 拒绝 429，状态保持 pending，runner 不被调用', async () => {
    const tight = new WorkProposalService({
      repo,
      db,
      runner: mockRunner,
      backlogPath,
      env: { ROUTINE_DAILY_TOKEN_BUDGET: '10' },
    });
    writeBacklog([openBacklogEntry('b1', 'open')]);
    const [proposal] = tight.generate().created;
    const session = sessions.create({ provider: 'openai', model: 'gpt-4o-mini' });
    messages.insert({ sessionId: session.id, role: 'assistant', content: 'x', tokens: 50 });
    await expect(tight.approve(proposal.id)).rejects.toMatchObject({ status: 429, code: 'BUDGET_EXCEEDED' });
    expect(runnerCalls).toHaveLength(0);
    expect(tight.list('pending')).toHaveLength(1);
    // 预算读数与 A 同源
    expect(tight.budget()).toMatchObject({ used: 50, limit: 10, exhausted: true });
  });
});

describe('/api/v1/proposals 路由', () => {
  function app(): express.Express {
    const e = express();
    e.use(express.json());
    e.use('/api/v1', createProposalsRoutes(new WorkProposalController(service)));
    e.use(errorHandler);
    return e;
  }

  it('generate → 201；GET list 可按 status 过滤；非法 status → 400', async () => {
    writeBacklog([openBacklogEntry('b1', 'open')]);
    const generated = await request(app()).post('/api/v1/proposals/generate').send({});
    expect(generated.status).toBe(201);
    expect(generated.body.created).toHaveLength(1);

    const pending = await request(app()).get('/api/v1/proposals?status=pending');
    expect(pending.status).toBe(200);
    expect(pending.body.items).toHaveLength(1);

    const all = await request(app()).get('/api/v1/proposals');
    expect(all.body.items).toHaveLength(1);

    const bad = await request(app()).get('/api/v1/proposals?status=bogus');
    expect(bad.status).toBe(400);
  });

  it('approve → 200 带 sessionId；reject → 200', async () => {
    writeBacklog([openBacklogEntry('b1', 'open'), openBacklogEntry('b2', 'open', '另一处失败')]);
    const generated = await request(app()).post('/api/v1/proposals/generate').send({});
    const [first, second] = generated.body.created as Array<{ id: string }>;

    const approved = await request(app()).post(`/api/v1/proposals/${first.id}/approve`).send({});
    expect(approved.status).toBe(200);
    expect(approved.body.sessionId).toBe('session-1');
    expect(approved.body.proposal.status).toBe('approved');

    const rejected = await request(app()).post(`/api/v1/proposals/${second.id}/reject`).send({});
    expect(rejected.status).toBe(200);
    expect(rejected.body.proposal.status).toBe('rejected');

    const pending = await request(app()).get('/api/v1/proposals?status=pending');
    expect(pending.body.items).toHaveLength(0);
  });
});

describe('内建 routine 与 runner 装配', () => {
  it('内建「每日工作提案扫描」：cron 0 9 * * *、enabled 默认 0、幂等', () => {
    const routineRepo = new RoutineRepository(db);
    const routineService = new RoutineService({ repo: routineRepo, db, runner: mockRunner, env: {} });
    const seed = (): boolean => seedBuiltinScanRoutine(routineService);
    expect(seed()).toBe(true);
    const builtin = routineService.list().find((r) => r.title === '每日工作提案扫描');
    expect(builtin).toBeDefined();
    expect(builtin!.cron).toBe('0 9 * * *');
    expect(builtin!.enabled).toBe(false);
    expect(builtin!.nextRunAt).toBeNull();
    // 幂等：再 seed 不重复建
    expect(seed()).toBe(false);
    expect(routineService.list().filter((r) => r.title === '每日工作提案扫描')).toHaveLength(1);
  });

  it('ProactiveAgentRunner：新建会话（title=提案标题）并后台发起 run', async () => {
    const seen: Array<{ sessionId?: string; message: string; provider: string }> = [];
    const fakeLoop = {
      async run(req: { sessionId?: string; message: string; provider: string }) {
        seen.push(req);
      },
    } as unknown as ConstructorParameters<typeof ProactiveAgentRunner>[0]['loop'];
    const runner = new ProactiveAgentRunner({ db, sessions, loop: fakeLoop });
    const settled: Array<{ started: boolean }> = [];
    const result = await runner.start({
      title: '工作提案标题',
      prompt: '请执行…',
      source: 'proposal',
      onSettled: (r) => settled.push({ started: r.started }),
    });
    expect(result.started).toBe(true);
    expect(result.sessionId).not.toBe('');
    const session = sessions.get(result.sessionId);
    expect(session?.title).toBe('工作提案标题');
    // 后台 run 是 fire-and-forget：等一拍让 microtask 落地
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(seen).toHaveLength(1);
    expect(seen[0].sessionId).toBe(result.sessionId);
    expect(seen[0].message).toBe('请执行…');
    expect(settled).toHaveLength(1);
    expect(settled[0].started).toBe(true);
  });
});
