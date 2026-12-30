/**
 * F-07 / F-10 服务端判据（批次 2.7）：deviceScope 统一授权模型、路由挂载与多令牌单次查询。
 *
 * hermetic：内存 SQLite + 最小 mock，不写 `.self-upgrade/`，不依赖并发流文件。
 */
import express from 'express';
import type { NextFunction, Request, RequestHandler, Response, Router } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL, applyMigrations } from '../src/repositories/schema.js';
import { RoutineRepository } from '../src/repositories/routine.repository.js';
import { SessionRepository } from '../src/repositories/session.repository.js';
import { MessageRepository } from '../src/services/memory/message.repository.js';
import { ToolCallRepository } from '../src/services/memory/tool-call.repository.js';
import { ApprovalRepository } from '../src/services/memory/approval.repository.js';
import { RecoveryService } from '../src/services/recovery.service.js';
import { RoutineService } from '../src/services/routine/routine.service.js';
import type { ProactiveRunner } from '../src/services/proactive/proactive-runner.service.js';
import { RoutineController } from '../src/controllers/routine.controller.js';
import { SessionsController } from '../src/controllers/sessions.controller.js';
import type { ToolsController } from '../src/controllers/tools.controller.js';
import { createRoutinesRoutes } from '../src/routes/routines.routes.js';
import { createProposalsRoutes } from '../src/routes/proposals.routes.js';
import { createSkillsRoutes } from '../src/routes/skills.routes.js';
import { createToolsRoutes } from '../src/routes/tools.routes.js';
import { createPolicyRoutes } from '../src/routes/policy.routes.js';
import { errorHandler } from '../src/middlewares/error-handler.js';
import { DEVICE_TOKEN_RE, deviceScope, deviceTokenHashesOf } from '../src/services/memory/session-access.js';
import { sha256Hex } from '../src/utils/hash.js';

const TOKEN_A = 'dt_' + 'a'.repeat(24);
const TOKEN_B = 'dt_' + 'b'.repeat(24);
const TOKEN_C = 'dt_' + 'c'.repeat(24);
const ADMIN = 'secret';
const strictScope = deviceScope({ isLoopback: () => false, adminToken: ADMIN });
const noAdminScope = deviceScope({ isLoopback: () => false, adminToken: '' });
const loopbackScope = deviceScope({ isLoopback: () => true, adminToken: '' });
const passScope: RequestHandler = (_req, _res, next) => next();

let db: Db;
let sessions: SessionRepository;
let controller: SessionsController;
let routineService: RoutineService;

function invokeScope(handler: RequestHandler, headers: Record<string, string> = {}): { err: unknown; locals: Record<string, unknown> } {
  const req = { header: (name: string) => headers[name.toLowerCase()] } as unknown as Request;
  const locals: Record<string, unknown> = {};
  const res = { locals } as unknown as Response;
  let err: unknown = null;
  const next = (e?: unknown) => { err = e ?? null; };
  handler(req, res, next as NextFunction);
  return { err, locals };
}

function hashesFor(headers: Record<string, string>): string[] {
  const req = { header: (name: string) => headers[name.toLowerCase()] } as unknown as Request;
  return deviceTokenHashesOf(req);
}

function serve(router: Router): express.Express {
  const app = express();
  app.use(express.json());
  app.use('/api/v1', router);
  app.use(errorHandler);
  return app;
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  applyMigrations(db);
  sessions = new SessionRepository(db);
  controller = new SessionsController(
    sessions,
    new MessageRepository(db),
    new ToolCallRepository(db),
    new ApprovalRepository(db),
    new RecoveryService(sessions),
  );
  const runner = {
    async start() {
      return { sessionId: 's1', started: true };
    },
  } as unknown as ProactiveRunner;
  routineService = new RoutineService({ repo: new RoutineRepository(db), db, runner, env: {} });
});

afterEach(() => {
  db.close();
});

describe('deviceScope 统一授权模型', () => {
  it('合法 dt_ + hex 设备令牌（含 X-Device-Tokens）无 loopback 放行并写入 deviceTokenHash', () => {
    expect(DEVICE_TOKEN_RE.test(TOKEN_A)).toBe(true);
    const { err, locals } = invokeScope(strictScope, { 'x-device-token': TOKEN_A });
    expect(err).toBeNull();
    expect(locals.deviceTokenHash).toBe(sha256Hex(TOKEN_A));
    expect(invokeScope(strictScope, { 'x-device-tokens': `dt_bad, ${TOKEN_B}, ${TOKEN_C}` }).locals.deviceTokenHash).toBe(sha256Hex(TOKEN_B));
    expect(invokeScope(strictScope, { 'x-device-token': TOKEN_A, 'x-device-tokens': TOKEN_B }).locals.deviceTokenHash).toBe(sha256Hex(TOKEN_A));
  });

  it('非回环无凭据 → 403 MANAGEMENT_FORBIDDEN', () => {
    const { err } = invokeScope(noAdminScope);
    expect(err).toMatchObject({ code: 'MANAGEMENT_FORBIDDEN', status: 403 });
  });

  it('非回环带无效设备令牌（dt_bad / 空串 / 65 位 hex 超长）→ 403', () => {
    for (const bad of ['dt_bad', '', '  ', 'dt_' + 'A'.repeat(24), 'dt_' + 'a'.repeat(65)]) {
      expect(invokeScope(noAdminScope, { 'x-device-token': bad }).err)
        .toMatchObject({ code: 'MANAGEMENT_FORBIDDEN', status: 403 });
    }
  });

  it('非回环带正确 adminToken → 放行；错误令牌 → 403', () => {
    expect(invokeScope(strictScope, { 'x-codelens-admin-token': ADMIN }).err).toBeNull();
    expect(invokeScope(strictScope, { 'x-codelens-admin-token': 'wrong' }).err)
      .toMatchObject({ code: 'MANAGEMENT_FORBIDDEN', status: 403 });
  });

  it('回环放行；注入 isLoopback: () => false 可测 fail-closed', () => {
    expect(invokeScope(loopbackScope).err).toBeNull();
    expect(invokeScope(deviceScope({ isLoopback: () => false, adminToken: '' })).err)
      .toMatchObject({ code: 'MANAGEMENT_FORBIDDEN', status: 403 });
  });

  it('channelTokens 透传：非回环凭渠道令牌放行；错误令牌 403', () => {
    const scope = deviceScope({ isLoopback: () => false, adminToken: '', channelTokens: ['chan-1'] });
    expect(invokeScope(scope, { 'x-codelens-admin-token': 'chan-1' }).err).toBeNull();
    expect(invokeScope(scope, { 'x-codelens-admin-token': 'wrong' }).err)
      .toMatchObject({ code: 'MANAGEMENT_FORBIDDEN', status: 403 });
  });
});
describe('deviceTokenHashesOf 多令牌解析', () => {
  it('JSON 数组：trim / 去重 / 上限 32，全部 sha256Hex', () => {
    const hashes = hashesFor({ 'x-device-tokens': JSON.stringify([` ${TOKEN_A} `, TOKEN_A, TOKEN_B]) });
    expect(hashes).toEqual([sha256Hex(TOKEN_A), sha256Hex(TOKEN_B)]);
    const many = Array.from({ length: 40 }, (_, i) => 'dt_' + i.toString(16).padStart(24, '0'));
    expect(hashesFor({ 'x-device-tokens': JSON.stringify(many) })).toHaveLength(32);
  });

  it('逗号分隔 / 单令牌回落 / 非法头 fail-closed 空数组', () => {
    expect(hashesFor({ 'x-device-tokens': `${TOKEN_A}, ${TOKEN_B}` }))
      .toEqual([sha256Hex(TOKEN_A), sha256Hex(TOKEN_B)]);
    expect(hashesFor({ 'x-device-token': TOKEN_A })).toEqual([sha256Hex(TOKEN_A)]);
    expect(hashesFor({})).toEqual([]);
    expect(hashesFor({ 'x-device-tokens': 'not-json[' })).toEqual([]);
    expect(hashesFor({ 'x-device-tokens': '[]' })).toEqual([]);
    expect(hashesFor({ 'x-device-tokens': '[123]' })).toEqual([]);
  });
});
describe('路由级 deviceScope 注入', () => {
  it('/api/v1/routines：无凭据 403、设备令牌/多令牌头写路由放行、admin token 放行', async () => {
    const app = serve(createRoutinesRoutes(new RoutineController(routineService), strictScope));
    const none = await request(app).get('/api/v1/routines');
    expect(none.status).toBe(403);
    expect(none.body.error.code).toBe('MANAGEMENT_FORBIDDEN');
    const byDevice = await request(app).get('/api/v1/routines').set('X-Device-Token', TOKEN_A);
    expect(byDevice.status).toBe(200);
    const byAdmin = await request(app).get('/api/v1/routines').set('X-Codelens-Admin-Token', ADMIN);
    expect(byAdmin.status).toBe(200);
    const byMulti = await request(app).post('/api/v1/routines').set('X-Device-Tokens', JSON.stringify(['dt_bad', TOKEN_A])).send({ title: 't', prompt: 'p', cron: '* * * * *' });
    expect(byMulti.status).toBe(201);
    const badMulti = await request(app).post('/api/v1/routines').set('X-Device-Tokens', JSON.stringify(['dt_bad', 'dt_' + 'a'.repeat(65)])).send({ title: 't', prompt: 'p', cron: '* * * * *' });
    expect(badMulti.status).toBe(403);
  });

  it('PATCH /api/v1/tools/:name 挂闸，GET /tools 只读面不挂', async () => {
    const mock = {
      list: (_req: Request, res: Response) => res.json({ items: [] }),
      patch: (_req: Request, res: Response) => res.json({ patched: true }),
    } as unknown as ToolsController;
    const app = serve(createToolsRoutes(mock, strictScope));
    expect((await request(app).get('/api/v1/tools')).status).toBe(200);
    const denied = await request(app).patch('/api/v1/tools/fs.read').send({ enabled: false });
    expect(denied.status).toBe(403);
    expect((await request(app).patch('/api/v1/tools/fs.read').set('X-Device-Token', TOKEN_A).send({})).status).toBe(200);
    expect((await request(app).patch('/api/v1/tools/fs.read').set('X-Codelens-Admin-Token', ADMIN).send({})).status).toBe(200);
  });

  it('POST /policy/rollback 挂闸；skills / proposals 整组挂闸', async () => {
    const policy = {
      listVersions: (_req: Request, res: Response) => res.json({ items: [] }),
      rollback: (_req: Request, res: Response) => res.json({ ok: true }),
    } as never;
    const pApp = serve(createPolicyRoutes(policy, strictScope));
    expect((await request(pApp).get('/api/v1/policy/versions')).status).toBe(200);
    expect((await request(pApp).post('/api/v1/policy/rollback').send({})).status).toBe(403);
    expect((await request(pApp).post('/api/v1/policy/rollback').set('X-Device-Token', TOKEN_A).send({})).status).toBe(200);

    const skills = { list: (_req: Request, res: Response) => res.json({ items: [] }) } as never;
    expect((await request(serve(createSkillsRoutes({ skills }, strictScope))).get('/api/v1/skills')).status).toBe(403);
    const proposals = { list: (_req: Request, res: Response) => res.json({ items: [] }) } as never;
    expect((await request(serve(createProposalsRoutes(proposals, strictScope))).get('/api/v1/proposals')).status).toBe(403);
  });
});
describe('RoutineController zod 边界', () => {
  function app(): express.Express {
    return serve(createRoutinesRoutes(new RoutineController(routineService), passScope));
  }

  it('enabled: 1 / "yes" / null / 未知键 → 400 VALIDATION_ERROR', async () => {
    for (const enabled of [1, 'yes', null]) {
      const bad = await request(app()).post('/api/v1/routines')
        .send({ title: 't', prompt: 'p', cron: '* * * * *', enabled });
      expect(bad.status).toBe(400);
      expect(bad.body.error.code).toBe('VALIDATION_ERROR');
    }
    const extra = await request(app()).post('/api/v1/routines')
      .send({ title: 't', prompt: 'p', cron: '* * * * *', extra: 1 });
    expect(extra.status).toBe(400);
  });

  it('合法布尔与 "true"/"false" → 201/200；空 patch → 400', async () => {
    for (const [enabled, expected] of [[true, true], [false, false], ['true', true], ['false', false]] as const) {
      const res = await request(app()).post('/api/v1/routines')
        .send({ title: 't', prompt: 'p', cron: '* * * * *', enabled });
      expect(res.status).toBe(201);
      expect(res.body.routine.enabled).toBe(expected);
      const patched = await request(app()).patch(`/api/v1/routines/${res.body.routine.id}`)
        .send({ enabled: !expected });
      expect(patched.status).toBe(200);
      expect(patched.body.routine.enabled).toBe(!expected);
    }
    expect((await request(app()).patch('/api/v1/routines/any').send({})).status).toBe(400);
  });
});
describe('GET /api/v1/sessions 多令牌单次查询（F-10）', () => {
  let idA: string;
  let idB: string;
  let idC: string;
  let listCalls: number;

  function app(): express.Express {
    const e = express();
    e.get('/api/v1/sessions', (req, res) => {
      listCalls += 1;
      controller.list(req, res);
    });
    e.get('/api/v1/sessions/search', (req, res) => controller.search(req, res));
    e.use(errorHandler);
    return e;
  }

  beforeEach(() => {
    listCalls = 0;
    idA = sessions.create({ provider: 'p', model: 'm', title: 'A', deviceTokenHash: sha256Hex(TOKEN_A) }).id;
    idB = sessions.create({ provider: 'p', model: 'm', title: 'B', deviceTokenHash: sha256Hex(TOKEN_B) }).id;
    idC = sessions.create({ provider: 'p', model: 'm', title: 'C', deviceTokenHash: sha256Hex(TOKEN_C) }).id;
    sessions.create({ provider: 'p', model: 'm', title: 'legacy' });
    const messages = new MessageRepository(db);
    messages.insert({ sessionId: idA, role: 'user', content: 'ZZQKEY alpha' });
    messages.insert({ sessionId: idB, role: 'user', content: 'ZZQKEY beta' });
    sessions.setSummary(idC, JSON.stringify({ at: 1, text: 'ZZQKEY gamma' }));
  });

  it('X-Device-Tokens JSON 数组：一次请求返回两设备并集', async () => {
    const res = await request(app())
      .get('/api/v1/sessions')
      .set('X-Device-Tokens', JSON.stringify([TOKEN_A, TOKEN_B]));
    expect(res.status).toBe(200);
    expect(listCalls).toBe(1);
    expect(res.body.total).toBe(2);
    expect((res.body.items as Array<{ id: string }>).map((s) => s.id).sort()).toEqual([idA, idB].sort());
  });

  it('逗号分隔 / 单令牌兼容 / 空与非法头 fail-closed', async () => {
    const csv = await request(app()).get('/api/v1/sessions').set('X-Device-Tokens', ` ${TOKEN_A} , ${TOKEN_B} `);
    expect((csv.body.items as Array<{ id: string }>).map((s) => s.id).sort()).toEqual([idA, idB].sort());
    const single = await request(app()).get('/api/v1/sessions').set('X-Device-Token', TOKEN_A);
    expect((single.body.items as Array<{ id: string }>).map((s) => s.id)).toEqual([idA]);
    for (const bad of ['', '[]', 'not-json[', '[123]']) {
      const res = await request(app()).get('/api/v1/sessions').set('X-Device-Tokens', bad);
      expect(res.status).toBe(200);
      expect(res.body.items).toEqual([]);
      expect(res.body.total).toBe(0);
    }
  });

  it('检索同样支持多令牌单次查询并隔离第三设备', async () => {
    const res = await request(app()).get('/api/v1/sessions/search?q=ZZQKEY')
      .set('X-Device-Tokens', JSON.stringify([TOKEN_A, TOKEN_B]));
    expect(res.status).toBe(200);
    expect((res.body.items as Array<{ sessionId: string }>).map((h) => h.sessionId).sort())
      .toEqual([idA, idB].sort());
    expect(res.body.items).toHaveLength(2);
    expect(idC).not.toBe('');
  });

  it('project 过滤 + 多令牌查询返回目标项目并集（不串项目）', async () => {
    sessions.patch(idA, { project: 'P' });
    sessions.patch(idB, { project: 'P' });
    sessions.patch(idC, { project: 'P' });
    const res = await request(app()).get('/api/v1/sessions?project=P').set('X-Device-Tokens', JSON.stringify([TOKEN_A, TOKEN_B]));
    expect(res.status).toBe(200);
    expect((res.body.items as Array<{ id: string }>).map((s) => s.id).sort()).toEqual([idA, idB].sort());
  });
});
