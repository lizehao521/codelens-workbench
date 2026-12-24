/**
 * 判据 · PlanController HTTP 五端点（R30-C4 · 补判据：此前 0 判据）。
 *
 * 靶区：server/src/controllers/plan.controller.ts + routes/plan.routes.ts
 * 诊断（轮 30）：`/api/v1/plans*` 与 `/plans` 在 server/tests 里 0 命中
 * （plan.service 有服务层判据，但 HTTP 层归属 / 校验 / 409 映射从未被测）。
 * 本文件钉住：
 *  1. POST /sessions/:sessionId/plans → 201 draft；get 详情回读一致；
 *  2. GET /sessions/:sessionId/plans → 本会话计划 + limit 生效；
 *  3. GET /plans/:planId → 200 / 未知 404 PLAN_NOT_FOUND / 非法 uuid 400；
 *  4. PUT /plans/:planId → 整体替换 title+steps（状态不变）；steps 空 400；
 *  5. PATCH /plans/:planId/status → 合法 200；非法流转 409 PLAN_INVALID_TRANSITION；非法取值 400；
 *  6. 归属（fail-closed）：无令牌 / 他人令牌 → 403 SESSION_ACCESS_DENIED；
 *     list 非法 query → 400 VALIDATION_ERROR。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/plan-controller-http.test.ts
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Request, Response } from 'express';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { SessionRepository } from '../src/services/memory/session.repository.js';
import { PlanRepository } from '../src/repositories/plan.repository.js';
import { PlanService } from '../src/services/plan/plan.service.js';
import { PlanController } from '../src/controllers/plan.controller.js';
import { sha256Hex } from '../src/utils/hash.js';

const DEVICE = 'device-token-r30';
const UNKNOWN_PLAN = '00000000-0000-4000-8000-000000000000';
let db: Db;
let sessions: SessionRepository;
let controller: PlanController;

function reqOf(opts: {
  params?: Record<string, string>;
  query?: Record<string, unknown>;
  body?: unknown;
  token?: string;
}): Request {
  return {
    params: opts.params ?? {},
    query: opts.query ?? {},
    body: opts.body ?? {},
    header: (name: string) => (name.toLowerCase() === 'x-device-token' ? opts.token : undefined),
  } as unknown as Request;
}

function resOf(): { res: Response; take: () => { status: number; body: any } } {
  let status = 200;
  let body: any;
  const res = {
    json: (b: unknown) => {
      body = b;
      return res;
    },
    status: (code: number) => {
      status = code;
      return res;
    },
  } as unknown as Response;
  return { res, take: () => ({ status, body }) };
}

function seedSession(): string {
  return sessions.create({ provider: 'p', model: 'm', deviceTokenHash: sha256Hex(DEVICE) }).id;
}

/** 走真实 controller.create 建计划（与 HTTP 同一条路径），返回 plan id。 */
function createPlan(sessionId: string, title = '发布计划'): string {
  const out = resOf();
  controller.create(
    reqOf({
      params: { sessionId },
      body: { title, steps: [{ title: '步骤一' }, { title: '步骤二', detail: '细节' }] },
      token: DEVICE,
    }),
    out.res,
  );
  return out.take().body.plan.id as string;
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  sessions = new SessionRepository(db);
  controller = new PlanController(sessions, new PlanService(new PlanRepository(db)));
});

afterEach(() => {
  db.close();
});

describe('R30-C4 · PlanController HTTP 五端点', () => {
  it('POST /sessions/:sessionId/plans → 201 draft 计划；GET /plans/:planId 回读一致', () => {
    const sid = seedSession();
    const out = resOf();
    controller.create(
      reqOf({
        params: { sessionId: sid },
        body: { title: '发布计划', steps: [{ title: '步骤一' }, { title: '步骤二', detail: '细节' }] },
        token: DEVICE,
      }),
      out.res,
    );
    const created = out.take();
    expect(created.status).toBe(201);
    expect(created.body.plan.status).toBe('draft');
    expect(created.body.plan.sessionId).toBe(sid);
    expect(created.body.plan.title).toBe('发布计划');
    expect(created.body.plan.steps).toEqual([{ title: '步骤一' }, { title: '步骤二', detail: '细节' }]);

    const detail = resOf();
    controller.detail(reqOf({ params: { planId: created.body.plan.id }, token: DEVICE }), detail.res);
    expect(detail.take().status).toBe(200);
    expect(detail.take().body.plan.id).toBe(created.body.plan.id);
  });

  it('GET /sessions/:sessionId/plans → 本会话计划全量；?limit=2 生效', () => {
    const sid = seedSession();
    createPlan(sid, '计划一');
    createPlan(sid, '计划二');
    createPlan(sid, '计划三');

    const all = resOf();
    controller.list(reqOf({ params: { sessionId: sid }, token: DEVICE }), all.res);
    expect(all.take().body.sessionId).toBe(sid);
    expect(all.take().body.plans).toHaveLength(3);

    const limited = resOf();
    controller.list(reqOf({ params: { sessionId: sid }, query: { limit: '2' }, token: DEVICE }), limited.res);
    expect(limited.take().body.plans).toHaveLength(2);
  });

  it('GET /plans/:planId：未知 uuid → 404 PLAN_NOT_FOUND；非法 uuid → 400 VALIDATION_ERROR', () => {
    expect(() => controller.detail(reqOf({ params: { planId: UNKNOWN_PLAN }, token: DEVICE }), resOf().res))
      .toThrowError(expect.objectContaining({ code: 'PLAN_NOT_FOUND', status: 404 }));
    expect(() => controller.detail(reqOf({ params: { planId: 'not-a-uuid' }, token: DEVICE }), resOf().res))
      .toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR', status: 400 }));
  });

  it('PUT /plans/:planId → 整体替换 title/steps（状态仍 draft）；空 steps → 400', () => {
    const sid = seedSession();
    const planId = createPlan(sid);
    const out = resOf();
    controller.replace(
      reqOf({ params: { planId }, body: { title: '新标题', steps: [{ title: '重排步骤' }] }, token: DEVICE }),
      out.res,
    );
    const replaced = out.take();
    expect(replaced.status).toBe(200);
    expect(replaced.body.plan.title).toBe('新标题');
    expect(replaced.body.plan.steps).toEqual([{ title: '重排步骤' }]);
    expect(replaced.body.plan.status).toBe('draft');

    expect(() =>
      controller.replace(reqOf({ params: { planId }, body: { title: 'x', steps: [] }, token: DEVICE }), resOf().res),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR', status: 400 }));
  });

  it('PATCH /plans/:planId/status：draft→approved 200；再次 approved 409 PLAN_INVALID_TRANSITION；非法取值 400', () => {
    const sid = seedSession();
    const planId = createPlan(sid);
    const first = resOf();
    controller.status(reqOf({ params: { planId }, body: { status: 'approved' }, token: DEVICE }), first.res);
    expect(first.take().status).toBe(200);
    expect(first.take().body.plan.status).toBe('approved');

    expect(() =>
      controller.status(reqOf({ params: { planId }, body: { status: 'approved' }, token: DEVICE }), resOf().res),
    ).toThrowError(expect.objectContaining({ code: 'PLAN_INVALID_TRANSITION', status: 409 }));
    expect(() =>
      controller.status(reqOf({ params: { planId }, body: { status: 'bogus' }, token: DEVICE }), resOf().res),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR', status: 400 }));
    expect(() =>
      controller.status(reqOf({ params: { planId: UNKNOWN_PLAN }, body: { status: 'approved' }, token: DEVICE }), resOf().res),
    ).toThrowError(expect.objectContaining({ code: 'PLAN_NOT_FOUND', status: 404 }));
  });

  it('归属 fail-closed：无令牌 / 他人令牌 → 403 SESSION_ACCESS_DENIED（list/detail/replace/status 全族）', () => {
    const sid = seedSession();
    const planId = createPlan(sid);
    for (const token of [undefined, 'other-device-token']) {
      expect(() => controller.list(reqOf({ params: { sessionId: sid }, token }), resOf().res))
        .toThrowError(expect.objectContaining({ code: 'SESSION_ACCESS_DENIED', status: 403 }));
      expect(() => controller.detail(reqOf({ params: { planId }, token }), resOf().res))
        .toThrowError(expect.objectContaining({ code: 'SESSION_ACCESS_DENIED', status: 403 }));
      expect(() =>
        controller.replace(reqOf({ params: { planId }, body: { title: 'x', steps: [{ title: 's' }] }, token }), resOf().res),
      ).toThrowError(expect.objectContaining({ code: 'SESSION_ACCESS_DENIED', status: 403 }));
      expect(() => controller.status(reqOf({ params: { planId }, body: { status: 'approved' }, token }), resOf().res))
        .toThrowError(expect.objectContaining({ code: 'SESSION_ACCESS_DENIED', status: 403 }));
    }
  });

  it('list 参数校验：非法 limit（abc / 0 / 101）与非法 sessionId → 400 VALIDATION_ERROR', () => {
    const sid = seedSession();
    createPlan(sid);
    for (const limit of ['abc', '0', '101']) {
      expect(() => controller.list(reqOf({ params: { sessionId: sid }, query: { limit }, token: DEVICE }), resOf().res))
        .toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR', status: 400 }));
    }
    expect(() => controller.list(reqOf({ params: { sessionId: 'not-a-uuid' }, token: DEVICE }), resOf().res))
      .toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR', status: 400 }));
  });
});
