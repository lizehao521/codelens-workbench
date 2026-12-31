import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { createRuntime, type Runtime } from '../src/runtime.js';
import type { RunStateService } from '../src/services/agent/run-state.service.js';

describe('GET /api/v1/runs/:runId/audit/export（T-13 路由层）', () => {
  let runtime: Runtime;
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = mkdtempSync(path.join(tmpdir(), 'codelens-audit-export-'));
    runtime = createRuntime({ dbPath: path.join(tmpRoot, 'audit.db') });
  });

  afterEach(async () => {
    await runtime.close();
    try { rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* best-effort */ }
  });

  const createSessionAndRun = async (): Promise<{ sessionId: string; runId: string; token: string }> => {
    const app = createApp({ runtime, autoStartModelSync: false });
    const s = await request(app)
      .post('/api/v1/sessions')
      .send({ provider: 'test', model: 'test' });
    expect(s.status).toBe(201);
    const sessionId = String(s.body.session?.id ?? '');
    const token = String(s.body.deviceToken ?? '');
    expect(sessionId).toBeTruthy();
    expect(token).toBeTruthy();
    const runId = 'run_audit_export_test';
    const service = (runtime.runsController as unknown as { service: RunStateService }).service;
    service.start({ runId, sessionId, provider: 'test', model: 'test', channel: null });
    return { sessionId, runId, token };
  };

  it('非法 format 返回 400 VALIDATION_ERROR（不新增错误码）', async () => {
    const app = createApp({ runtime, autoStartModelSync: false });
    const res = await request(app)
      .get('/api/v1/runs/any/audit/export?format=xml')
      .set('X-Device-Token', 'dt_' + 'a'.repeat(24));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('不存在的 run 返回 404 RUN_NOT_FOUND', async () => {
    const app = createApp({ runtime, autoStartModelSync: false });
    const res = await request(app)
      .get('/api/v1/runs/no_such_run/audit/export?format=md')
      .set('X-Device-Token', 'dt_' + 'a'.repeat(24));
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('RUN_NOT_FOUND');
  });

  it('已绑定会话缺设备令牌返回 403 SESSION_ACCESS_DENIED', async () => {
    const { runId, token } = await createSessionAndRun();
    const app = createApp({ runtime, autoStartModelSync: false });
    const res = await request(app).get(`/api/v1/runs/${runId}/audit/export?format=md`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('SESSION_ACCESS_DENIED');
  });

  it('合法令牌导出 MD 与 JSON：Content-Type / Disposition 正确且脱敏', async () => {
    const { runId, token } = await createSessionAndRun();
    const app = createApp({ runtime, autoStartModelSync: false });
    const md = await request(app)
      .get(`/api/v1/runs/${runId}/audit/export?format=md`)
      .set('X-Device-Token', token);
    expect(md.status).toBe(200);
    expect(md.headers['content-type']).toContain('text/markdown');
    expect(md.headers['content-disposition']).toContain(`codelens-audit-${runId}.md`);
    expect(md.text).toContain('## 1. 工具调用');
    expect(md.text).toContain('## 5. 质量评分');
    expect(md.text).not.toContain(token);

    const js = await request(app)
      .get(`/api/v1/runs/${runId}/audit/export?format=json`)
      .set('X-Device-Token', token);
    expect(js.status).toBe(200);
    expect(js.headers['content-type']).toContain('application/json');
    expect(js.headers['content-disposition']).toContain(`codelens-audit-${runId}.json`);
    expect(() => JSON.parse(js.text)).not.toThrow();
  });
});
