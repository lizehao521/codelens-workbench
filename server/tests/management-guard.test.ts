/**
 * 管理面鉴权（D27）判据。
 *
 * 覆盖中间件凭据语义与路由接线：每个管理写接口必须显式挂 guard，
 * 避免只测中间件行为、实际路由漏接线。
 */

import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { managementGuard } from '../src/middlewares/management-guard.js';
import { readAdminChannelTokens, readAdminToken } from '../src/config/admin-token.js';
import { errorHandler } from '../src/middlewares/error-handler.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const routesDir = path.resolve(here, '..', 'src', 'routes');

function guardedApp(options: Parameters<typeof managementGuard>[0] = {}) {
  const app = express();
  app.get('/mgmt', managementGuard(options), (_req, res) => {
    res.json({ ok: true });
  });
  app.use(errorHandler);
  return app;
}

describe('managementGuard 行为', () => {
  it('ADMIN_TOKEN 未设置 = 空串；设置后 trim', () => {
    expect(readAdminToken({} as NodeJS.ProcessEnv)).toBe('');
    expect(readAdminToken({ ADMIN_TOKEN: '  tok  ' } as NodeJS.ProcessEnv)).toBe('tok');
  });

  it('ADMIN_CHANNEL_TOKENS 逗号分隔、trim 并忽略空项', () => {
    expect(readAdminChannelTokens({ ADMIN_CHANNEL_TOKENS: ' alpha, , beta , ' } as NodeJS.ProcessEnv))
      .toEqual(['alpha', 'beta']);
  });

  it('未配置 token 时本机（loopback）放行', async () => {
    const res = await request(guardedApp({ adminToken: '', channelTokens: [], isLoopback: () => true })).get('/mgmt');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('未配置 token 时非回环地址返回 403（fail-closed）', async () => {
    const res = await request(guardedApp({ adminToken: '', channelTokens: [], isLoopback: () => false })).get('/mgmt');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('MANAGEMENT_FORBIDDEN');
  });

  it('配置管理员 token 后缺失/错误分别返回 403，正确 header 放行', async () => {
    const app = guardedApp({ adminToken: 's3cret-token', channelTokens: [], isLoopback: () => true });
    const missing = await request(app).get('/mgmt');
    const wrong = await request(app).get('/mgmt').set('X-Codelens-Admin-Token', 'nope');
    const ok = await request(app).get('/mgmt').set('X-Codelens-Admin-Token', 's3cret-token');
    expect(missing.status).toBe(403);
    expect(wrong.status).toBe(403);
    expect(ok.status).toBe(200);
  });

  it('配置 token 后 Authorization: Bearer 也可通过', async () => {
    const app = guardedApp({ adminToken: 's3cret-token', channelTokens: [], isLoopback: () => false });
    const res = await request(app).get('/mgmt').set('Authorization', 'Bearer s3cret-token');
    expect(res.status).toBe(200);
  });

  it('配置 token 后，回环来源也必须携带正确 token', async () => {
    const res = await request(guardedApp({ adminToken: 's3cret-token', channelTokens: [], isLoopback: () => true })).get('/mgmt');
    expect(res.status).toBe(403);
  });

  it('配置渠道 token 后，回环来源也必须携带渠道 token', async () => {
    const app = guardedApp({ adminToken: '', channelTokens: ['machine-token'], isLoopback: () => true });
    const missing = await request(app).get('/mgmt');
    const accepted = await request(app).get('/mgmt').set('X-Codelens-Admin-Token', 'machine-token');
    expect(missing.status).toBe(403);
    expect(accepted.status).toBe(200);
  });
});

describe('管理面路由已挂 guard（接线判据）', () => {
  const routerWideGuardFiles = [
    'mcp.routes.ts',
    'plugins.routes.ts',
    'checkpoints.routes.ts',
    'sandbox-grants.routes.ts',
  ];

  for (const file of routerWideGuardFiles) {
    it(`${file} 必须使用 managementGuard`, () => {
      const src = readFileSync(path.join(routesDir, file), 'utf8');
      expect(src).toMatch(/router\.use\(\s*managementGuard\(\)\s*\)/);
    });
  }

  const guardedWriteRoutes = [
    { file: 'policy.routes.ts', pattern: /router\.post\(\s*'\/policy\/rollback'\s*,\s*managementGuard\(\)\s*,/ },
    { file: 'skills.routes.ts', pattern: /router\.post\(\s*'\/skills'\s*,\s*managementGuard\(\)\s*,/ },
    { file: 'skills.routes.ts', pattern: /router\.delete\(\s*'\/skills\/:name'\s*,\s*managementGuard\(\)\s*,/ },
    { file: 'rsi-scheduler.routes.ts', pattern: /router\.post\(\s*'\/rsi\/scheduler\/trigger'\s*,\s*managementGuard\(\)\s*,/ },
    { file: 'rsi-scheduler.routes.ts', pattern: /router\.post\(\s*'\/rsi\/scheduler\/trigger-async'\s*,\s*managementGuard\(\)\s*,/ },
  ];

  for (const route of guardedWriteRoutes) {
    it(`${route.file} 的写接口 ${route.pattern.source} 必须挂 guard`, () => {
      const src = readFileSync(path.join(routesDir, route.file), 'utf8');
      expect(src).toMatch(route.pattern);
    });
  }

  it('sandbox-permissions 的 PUT 写面必须使用 managementGuard', () => {
    const src = readFileSync(path.join(routesDir, 'sandbox-permissions.routes.ts'), 'utf8');
    expect(src).toMatch(/router\.put\(\s*'\/'\s*,\s*managementGuard\(\)\s*,/);
  });
});
