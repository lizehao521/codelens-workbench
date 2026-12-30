/**
 * 批次 3.2 · 工作区快照双重闸门中间件化与 PlanController 装配判据（F-17 / §5）。
 *
 * hermetic：不写真实文件、不创建 DB、不启动 HTTP 服务。
 * 钉住四组不变式：
 *  1. 中间件层与共享 helper 的 409/400 响应体逐字节同 HEAD，闸门顺序「先能力、后确认头」；
 *  2. 路由层：GET /checkpoints 不挂能力闸门；run 读与两条 rollback POST 挂对应闸门；
 *  3. controller 直调兼容：409/400 响应体同 HEAD，常量 re-export 身份一致；
 *  4. 装配统一：app.ts 不再 import createPlanController，runtime.ts 装配并返回 planController。
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Request, RequestHandler, Response, Router } from 'express';
import { describe, expect, it, vi } from 'vitest';
import {
  ROLLBACK_CONFIRM_HEADER,
  ROLLBACK_CONFIRM_VALUE,
  checkpointGatesBlocked,
  requireConfirmHeader,
  requireCheckpointGates,
} from '../src/middlewares/checkpoint-gates.js';
import {
  ROLLBACK_CONFIRM_HEADER as CONTROLLER_HEADER,
  ROLLBACK_CONFIRM_VALUE as CONTROLLER_VALUE,
  CheckpointsController,
} from '../src/controllers/checkpoints.controller.js';
import { createCheckpointsRoutes } from '../src/routes/checkpoints.routes.js';

const REPO_ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const CAPABILITY_409 = {
  enabled: false,
  error: {
    code: 'CAPABILITY_DISABLED',
    message: 'CHECKPOINT_ENABLED 未开启',
    hint: '在 server/.env 设置 CHECKPOINT_ENABLED=1 后重启服务即可启用工作区快照',
  },
};
const CONFIRM_400 = {
  error: {
    code: 'CONFIRM_HEADER_REQUIRED',
    message: '需要显式头 x-codelens-confirm: rollback 以确认回滚',
  },
};

interface MockRes {
  statusCode: number;
  body: unknown;
  status(code: number): MockRes;
  json(body: unknown): MockRes;
}

function mockRes(): MockRes {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(body: unknown) {
      res.body = body;
      return res;
    },
  };
  return res;
}

function mockReq(headers: Record<string, string | string[] | undefined> = {}): Request {
  return { headers, query: {}, params: {}, body: {} } as unknown as Request;
}

function makeController(enabled: boolean): CheckpointsController {
  const service = {
    enabled,
    repo: { get: () => undefined },
    getRun: () => ({ sessions: [] }),
    restore: async () => ({ ok: true, restored: [], failed: [] }),
    restoreRun: async () => ({ ok: true, restored: [], failed: [] }),
  } as never;
  const sessions = { get: () => undefined } as never;
  return new CheckpointsController(service, sessions);
}

function routeHandles(router: Router, routePath: string): unknown[] {
  type Layer = { route?: { path: string; stack: Array<{ handle: unknown }> } };
  const stack = (router as unknown as { stack: Layer[] }).stack;
  const route = stack.find((layer) => layer.route?.path === routePath);
  return route?.route.stack.map((layer) => layer.handle) ?? [];
}

describe('checkpoint 闸门中间件与共享 helper', () => {
  it('常量单一来源：confirm 头与值严格对齐', () => {
    expect(ROLLBACK_CONFIRM_HEADER).toBe('x-codelens-confirm');
    expect(ROLLBACK_CONFIRM_VALUE).toBe('rollback');
    expect(CONTROLLER_HEADER).toBe(ROLLBACK_CONFIRM_HEADER);
    expect(CONTROLLER_VALUE).toBe(ROLLBACK_CONFIRM_VALUE);
  });

  it('能力未启用 → 409 完整 body，且闸门顺序先于确认头', () => {
    const res = mockRes();
    const blocked = checkpointGatesBlocked(
      { enabled: false, confirmHeader: ROLLBACK_CONFIRM_VALUE },
      res as unknown as Response,
    );
    expect(blocked).toBe(true);
    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual(CAPABILITY_409);
  });

  it('确认头缺失 / 值错误 / 首值错误 → 400 完整 body；trim 后严格相等才放行', () => {
    for (const confirmHeader of [undefined, 'yes', '', ['', 'rollback'], [' rollback ']]) {
      const res = mockRes();
      const blocked = checkpointGatesBlocked(
        { enabled: true, confirmHeader },
        res as unknown as Response,
      );
      if (Array.isArray(confirmHeader) && confirmHeader[0] === ' rollback ') {
        expect(blocked).toBe(false);
        expect(res.statusCode).toBe(200);
        continue;
      }
      expect(blocked).toBe(true);
      expect(res.statusCode).toBe(400);
      expect(res.body).toEqual(CONFIRM_400);
    }
  });

});

describe('checkpoint 闸门组合与独立中间件', () => {
  it('仅判能力时不检查确认头：两闸都过 → next() 恰好 1 次', () => {
    const res = mockRes();
    const next = vi.fn();
    expect(checkpointGatesBlocked({ enabled: true }, res as unknown as Response)).toBe(false);
    const gate = requireCheckpointGates(() => true);
    gate(mockReq(), res as unknown as Response, next);
    expect(res.statusCode).toBe(200);
    expect(res.body).toBeUndefined();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('组合闸门 confirm=true：缺头/错值 400；未启用+有头仍 409；通过则 next 1 次', () => {
    const bad = mockRes();
    const badNext = vi.fn();
    requireCheckpointGates(() => true, { confirm: true })(mockReq(), bad as unknown as Response, badNext);
    expect(bad.statusCode).toBe(400);
    expect(bad.body).toEqual(CONFIRM_400);
    expect(badNext).not.toHaveBeenCalled();
    const disabled = mockRes();
    const disabledNext = vi.fn();
    requireCheckpointGates(() => false, { confirm: true })(
      mockReq({ [ROLLBACK_CONFIRM_HEADER]: ROLLBACK_CONFIRM_VALUE }),
      disabled as unknown as Response,
      disabledNext,
    );
    expect(disabled.statusCode).toBe(409);
    expect(disabled.body).toEqual(CAPABILITY_409);
    expect(disabledNext).not.toHaveBeenCalled();
    const ok = mockRes();
    const okNext = vi.fn();
    requireCheckpointGates(() => true, { confirm: true })(
      mockReq({ [ROLLBACK_CONFIRM_HEADER]: ' rollback ' }),
      ok as unknown as Response,
      okNext,
    );
    expect(ok.statusCode).toBe(200);
    expect(okNext).toHaveBeenCalledTimes(1);
  });

  it('独立中间件 requireConfirmHeader 与组合闸门同构', () => {
    const confirm = mockRes();
    const confirmNext = vi.fn();
    requireConfirmHeader()(mockReq(), confirm as unknown as Response, confirmNext);
    expect(confirm.statusCode).toBe(400);
    expect(confirm.body).toEqual(CONFIRM_400);
    expect(confirmNext).not.toHaveBeenCalled();
  });
});

function hasConfirmGate(handles: unknown[]): boolean {
  return handles.some((handle) => (handle as RequestHandler).name === requireConfirmHeader().name);
}

describe('checkpoints 路由闸门挂载', () => {
  it('GET /checkpoints 不挂能力闸门；run 读与两条 rollback POST 挂对应闸门', () => {
    const gate: RequestHandler = requireCheckpointGates(() => true);
    const router = createCheckpointsRoutes({ checkpoints: makeController(true) }, gate);
    expect(routeHandles(router, '/checkpoints')).not.toContain(gate);
    expect(hasConfirmGate(routeHandles(router, '/checkpoints'))).toBe(false);
    expect(routeHandles(router, '/checkpoints/runs/:runId')).toContain(gate);
    expect(hasConfirmGate(routeHandles(router, '/checkpoints/runs/:runId'))).toBe(false);
    expect(routeHandles(router, '/checkpoints/:id/rollback')).toContain(gate);
    expect(hasConfirmGate(routeHandles(router, '/checkpoints/:id/rollback'))).toBe(true);
    expect(routeHandles(router, '/checkpoints/runs/:runId/rollback')).toContain(gate);
    expect(hasConfirmGate(routeHandles(router, '/checkpoints/runs/:runId/rollback'))).toBe(true);
    // 顺序锁（P2-2）：能力闸门必须排在确认头闸门之前，否则「能力未开」会被误报成 400。
    const confirmName = requireConfirmHeader().name;
    for (const path of ['/checkpoints/:id/rollback', '/checkpoints/runs/:runId/rollback']) {
      const handles = routeHandles(router, path);
      const capIdx = handles.indexOf(gate);
      const confirmIdx = handles.findIndex((handle) => (handle as RequestHandler).name === confirmName);
      expect(capIdx).toBeGreaterThanOrEqual(0);
      expect(confirmIdx).toBeGreaterThanOrEqual(0);
      expect(capIdx).toBeLessThan(confirmIdx);
    }
  });

  it('默认闸门读 controller.capabilityEnabled；GET /checkpoints 未启用仍返回空集', () => {
    const disabled = makeController(false);
    expect(disabled.capabilityEnabled).toBe(false);
    const router = createCheckpointsRoutes({ checkpoints: disabled });
    const gate = routeHandles(router, '/checkpoints/runs/:runId')[0] as RequestHandler;
    const res = mockRes();
    const next = vi.fn();
    gate(mockReq(), res as unknown as Response, next);
    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual(CAPABILITY_409);
    expect(next).not.toHaveBeenCalled();
    const listHandler = routeHandles(router, '/checkpoints').at(-1) as RequestHandler;
    const listRes = mockRes();
    listHandler(mockReq(), listRes as unknown as Response, vi.fn());
    expect(listRes.statusCode).toBe(200);
    expect(listRes.body).toEqual({ enabled: false, checkpoints: [] });
  });

  it('router.stack 上的确认头闸门实际拦下缺头请求（400）', () => {
    const router = createCheckpointsRoutes({ checkpoints: makeController(true) });
    const handles = routeHandles(router, '/checkpoints/:id/rollback');
    const confirmGate = handles.find(
      (handle) => (handle as RequestHandler).name === requireConfirmHeader().name,
    ) as RequestHandler;
    const res = mockRes();
    const next = vi.fn();
    confirmGate(mockReq(), res as unknown as Response, next);
    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual(CONFIRM_400);
    expect(next).not.toHaveBeenCalled();
  });
});

describe('CheckpointsController 直调兼容', () => {
  it('rollback / getRun / rollbackRun 未启用 → 409 响应体与 HEAD 逐字一致', async () => {
    const controller = makeController(false);
    const req = mockReq({ [ROLLBACK_CONFIRM_HEADER]: ROLLBACK_CONFIRM_VALUE });
    const r1 = mockRes();
    await controller.rollback(req, r1 as unknown as Response);
    expect(r1.statusCode).toBe(409);
    expect(r1.body).toEqual(CAPABILITY_409);
    const r2 = mockRes();
    controller.getRun(req, r2 as unknown as Response);
    expect(r2.statusCode).toBe(409);
    expect(r2.body).toEqual(CAPABILITY_409);
    const r3 = mockRes();
    await controller.rollbackRun(req, r3 as unknown as Response);
    expect(r3.statusCode).toBe(409);
    expect(r3.body).toEqual(CAPABILITY_409);
  });

  it('rollback / rollbackRun 缺头或值错误 → 400 响应体与 HEAD 逐字一致', async () => {
    const controller = makeController(true);
    for (const headers of [{}, { [ROLLBACK_CONFIRM_HEADER]: 'yes' }]) {
      const r1 = mockRes();
      await controller.rollback(mockReq(headers), r1 as unknown as Response);
      expect(r1.statusCode).toBe(400);
      expect(r1.body).toEqual(CONFIRM_400);
      const r2 = mockRes();
      await controller.rollbackRun(mockReq(headers), r2 as unknown as Response);
      expect(r2.statusCode).toBe(400);
      expect(r2.body).toEqual(CONFIRM_400);
    }
  });
});

describe('PlanController 装配统一（源码静态断言）', () => {
  const read = (rel: string): string => readFileSync(path.join(REPO_ROOT, rel), 'utf8');

  it('app.ts 不再 import createPlanController，改为消费 runtime.planController', () => {
    const appSrc = read('server/src/app.ts');
    expect(appSrc).not.toContain('createPlanController');
    expect(appSrc).toContain('plans: runtime.planController');
  });

  it('runtime.ts 装配并返回 planController', () => {
    const runtimeSrc = read('server/src/runtime.ts');
    expect(runtimeSrc).toContain("import { createPlanController } from './plan-wiring.js'");
    expect(runtimeSrc).toContain('const planController = createPlanController(db)');
    expect(runtimeSrc).toContain('planController: ReturnType<typeof createPlanController>');
    expect(runtimeSrc).toContain('    planController,');
  });
});
