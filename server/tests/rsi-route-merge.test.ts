/**
 * 批次 2.6 · /rsi/proposals/:id 路由唯一归属与 storeProposalArtifact 单一实现验证。
 *
 * 全程只读磁盘（仅读 routes 源码 + 探测随机不存在 id 的 404），绝不向 .self-upgrade 写文件。
 */

import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Router } from 'express';
import { createRsiApplyRoutes, storeProposalArtifact as fromApply } from '../src/routes/rsi-apply.routes.js';
import { createRsiProposalsRoutes } from '../src/routes/rsi-proposals.routes.js';
import { RsiProposalsController, storeProposalArtifact as fromCtrl } from '../src/controllers/rsi-proposals.controller.js';

type RouteLayerLike = {
  route?: {
    path?: string;
    methods?: Record<string, boolean>;
  };
};

function routeSignatures(router: Router): string[] {
  const layers = (router.stack as unknown as RouteLayerLike[]).filter((layer) => Boolean(layer.route));
  const out: string[] = [];
  for (const layer of layers) {
    const route = layer.route!;
    const methods = Object.keys(route.methods ?? {}).filter((m) => route.methods![m]);
    for (const m of methods) {
      out.push(`${m.toUpperCase()} ${route.path}`);
    }
  }
  return out.sort();
}

function makeRes() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      res.body = payload;
      return res;
    },
  };
  return res;
}

function errorCodeOf(body: unknown): string | undefined {
  return (body as { error?: { code?: string } } | undefined)?.error?.code;
}

describe('/rsi 重合路由合并 · 静态与 Express stack 断言', () => {
  it('静态路由注册唯一：rsi-apply 无 GET 与 /proposals/:id，rsi-proposals 恰好 1 处', () => {
    const applySrc = readFileSync(fileURLToPath(new URL('../src/routes/rsi-apply.routes.ts', import.meta.url)), 'utf8');
    const proposalsSrc = readFileSync(fileURLToPath(new URL('../src/routes/rsi-proposals.routes.ts', import.meta.url)), 'utf8');
    expect(applySrc.includes("'/proposals/:id'")).toBe(false);
    expect(applySrc.includes('router.get(')).toBe(false);
    expect(applySrc.match(/router\.post\(/g)?.length).toBe(2);
    const matches = proposalsSrc.match(/router\.get\('\/proposals\/:id'/g) ?? [];
    expect(matches.length).toBe(1);
  });

  it('createRsiApplyRoutes 仅暴露 POST /apply-patch 与 POST /verify', () => {
    const router = createRsiApplyRoutes({} as never, {} as never, {} as never);
    expect(routeSignatures(router)).toEqual(['POST /apply-patch', 'POST /verify']);
  });

  it('createRsiProposalsRoutes 恰好暴露 4 条路由且 GET /proposals/:id 唯一', () => {
    const deps = { proposals: {} as never, reflection: {} as never };
    const router = createRsiProposalsRoutes(deps);
    expect(routeSignatures(router)).toEqual([
      'GET /failed-runs',
      'GET /proposals/:id',
      'GET /reflection',
      'POST /proposals',
    ]);
  });
});

describe('/rsi 重合路由合并 · storeProposalArtifact 与 getProposal 行为', () => {
  it('storeProposalArtifact 在 rsi-apply 与 controller 中为同一函数引用', () => {
    expect(fromApply).toBe(fromCtrl);
  });

  it('storeProposalArtifact 对非法 id 在写盘前拒绝且不产生越界文件', async () => {
    const escapedFile = fileURLToPath(new URL('../../.self-upgrade/evil-b26-absent.json', import.meta.url));
    expect(existsSync(escapedFile)).toBe(false);
    await expect(fromApply('../evil-b26-absent', { ok: true })).rejects.toThrow('INVALID_PROPOSAL_ID');
    expect(existsSync(escapedFile)).toBe(false);
    await expect(fromApply('a/b', {})).rejects.toThrow('INVALID_PROPOSAL_ID');
  });

  it('getProposal 对目录穿越 / 含斜杠 / 空 id 返回 400 VALIDATION_ERROR', () => {
    const ctrl = new RsiProposalsController({} as never);
    for (const badId of ['../secret', 'sub/dir', '', 'a b', 'x'.repeat(129)]) {
      const res = makeRes();
      ctrl.getProposal({ params: { id: badId } } as never, res as never);
      expect(res.statusCode).toBe(400);
      expect(errorCodeOf(res.body)).toBe('VALIDATION_ERROR');
      expect(res.body).toEqual({ error: { code: 'VALIDATION_ERROR', message: '无效的 proposalId' } });
    }
  });

  it('getProposal 对含点号 id v1.2 返回 400 VALIDATION_ERROR（与 HEAD PROPOSAL_ID_RE 一致）', () => {
    const ctrl = new RsiProposalsController({} as never);
    const res = makeRes();
    ctrl.getProposal({ params: { id: 'v1.2' } } as never, res as never);
    expect(res.statusCode).toBe(400);
    expect(errorCodeOf(res.body)).toBe('VALIDATION_ERROR');
    expect(res.body).toEqual({ error: { code: 'VALIDATION_ERROR', message: '无效的 proposalId' } });
  });

  it('getProposal 对合法但不存在的随机 id 返回 404 NOT_FOUND（零写盘）', () => {
    const ctrl = new RsiProposalsController({} as never);
    const randomId = `nonexistent_${Date.now()}_${Math.floor(Math.random() * 1e9)}`;
    const expectedFile = fileURLToPath(new URL(`../../.self-upgrade/proposals/${randomId}.json`, import.meta.url));
    expect(existsSync(expectedFile)).toBe(false);
    const res = makeRes();
    ctrl.getProposal({ params: { id: randomId } } as never, res as never);
    expect(res.statusCode).toBe(404);
    expect(errorCodeOf(res.body)).toBe('NOT_FOUND');
    expect(res.body).toEqual({ error: { code: 'NOT_FOUND', message: `提案不存在：${randomId}` } });
    expect(existsSync(expectedFile)).toBe(false);
  });
});
