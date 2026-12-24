/**
 * 制品（artifacts）面板判据 · HTTP 面（轮 14 · 双循环互审）：
 * `controllers/artifacts.controller.ts` + `routes/artifacts.routes.ts`。
 *
 * 覆盖：
 *  1. 归属：无令牌/错令牌 → 403 SESSION_ACCESS_DENIED；未知会话 → 404；非法 UUID → 400；
 *     历史空哈希会话 → 403（D22 口径，R14-C4 注释口径）；
 *  2. 错误映射：ARTIFACT_NOT_FOUND 404 / ARTIFACT_PATH_ESCAPE 400 /
 *     ARTIFACT_TOO_LARGE 413，三枚错码已登记 ErrorCode（knownCode=true，R14-C2）；
 *  3. 路由接线：异步 detail 的 rejection 经 `.catch(next)` 落到统一错误壳。
 * service 层与安全不变量见 tests/artifacts-panel.test.ts。
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import type { Request, Response } from 'express';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { SessionRepository, type SessionRow } from '../src/services/memory/session.repository.js';
import { ToolCallRepository } from '../src/services/memory/tool-call.repository.js';
import { ToolResultRepository } from '../src/services/memory/tool-result.repository.js';
import { ArtifactService, MAX_ARTIFACT_READ_BYTES } from '../src/services/artifacts/artifact.service.js';
import { ArtifactsController } from '../src/controllers/artifacts.controller.js';
import { createArtifactsRoutes } from '../src/routes/artifacts.routes.js';
import { errorHandler } from '../src/middlewares/error-handler.js';
import { AppError, isKnownErrorCode } from '../src/utils/errors.js';
import { sha256Hex } from '../src/utils/hash.js';

const DEVICE = 'device-token-round14';
let db: Db;
let sessions: SessionRepository;
let toolCalls: ToolCallRepository;
let toolResults: ToolResultRepository;
let sandboxRoot: string;
let controller: ArtifactsController;

function reqOf(opts: { params?: Record<string, string>; token?: string }): Request {
  return {
    params: opts.params ?? {},
    query: {},
    body: {},
    header: (name: string) => (name.toLowerCase() === 'x-device-token' ? opts.token : undefined),
  } as unknown as Request;
}

function resOf(): { res: Response; take: () => unknown } {
  let payload: unknown;
  const res = { json: (b: unknown) => { payload = b; return res; }, status: () => res } as unknown as Response;
  return { res, take: () => payload };
}

function seedSession(token: string | null = DEVICE): SessionRow {
  return sessions.create({ provider: 'p', model: 'm', deviceTokenHash: token === null ? null : sha256Hex(token) });
}

async function seedArtifact(opts: {
  sessionId: string;
  name?: string;
  artifactPath?: string;
  content?: string;
}): Promise<{ resultId: string; relPath: string }> {
  const relPath = opts.artifactPath ?? `.artifacts/${opts.name ?? 'a.json'}`;
  const content = opts.content ?? '{"ok":true}';
  if (opts.artifactPath === undefined) {
    const abs = path.join(sandboxRoot, relPath);
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    await fsp.writeFile(abs, content, 'utf8');
  }
  const call = toolCalls.insert({
    sessionId: opts.sessionId, messageId: null, callId: `call-${Math.random().toString(36).slice(2)}`,
    toolName: 'fs.read', toolWireName: 'fs_read', displayName: '读取文件',
    category: 'file', source: 'builtin', risk: 'low', approvalMode: 'none', channel: 'react',
    iteration: 0, argsJson: '{}', argsDigest: 'digest',
  });
  const row = toolResults.insert({
    toolCallId: call.id, inlinePreview: content.slice(0, 20), artifactPath: relPath,
    bytes: Buffer.byteLength(content), truncated: false, sha256: null,
  });
  return { resultId: row.id, relPath };
}

async function sparseFile(relPath: string, size: number): Promise<void> {
  const abs = path.join(sandboxRoot, relPath);
  await fsp.mkdir(path.dirname(abs), { recursive: true });
  const h = await fsp.open(abs, 'w');
  try { await h.truncate(size); } finally { await h.close(); }
}

beforeAll(async () => { sandboxRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'codelens-artifacts-http-')); });
afterAll(async () => { await fsp.rm(sandboxRoot, { recursive: true, force: true }); });
beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  sessions = new SessionRepository(db);
  toolCalls = new ToolCallRepository(db);
  toolResults = new ToolResultRepository(db);
  controller = new ArtifactsController(sessions, new ArtifactService(toolResults, sandboxRoot));
});
afterEach(() => { db.close(); });

describe('R14-C3 控制器：归属校验与错误映射', () => {
  it('list：无令牌 / 错令牌 → 403；正确令牌 → 200 列表', async () => {
    const s = seedSession();
    await seedArtifact({ sessionId: s.id, name: 'list.json' });
    expect(() => controller.list(reqOf({ params: { sessionId: s.id } }), resOf().res))
      .toThrowError(expect.objectContaining({ code: 'SESSION_ACCESS_DENIED', status: 403 }));
    expect(() => controller.list(reqOf({ params: { sessionId: s.id }, token: 'wrong' }), resOf().res))
      .toThrowError(expect.objectContaining({ code: 'SESSION_ACCESS_DENIED', status: 403 }));
    const ok = resOf();
    controller.list(reqOf({ params: { sessionId: s.id }, token: DEVICE }), ok.res);
    const body = ok.take() as { sessionId: string; artifacts: Array<{ path: string }> };
    expect(body.sessionId).toBe(s.id);
    expect(body.artifacts).toHaveLength(1);
  });

  it('list：非法 sessionId → 400；未知会话 → 404；历史空哈希会话 → 403（D22）', () => {
    expect(() => controller.list(reqOf({ params: { sessionId: 'not-a-uuid' }, token: DEVICE }), resOf().res))
      .toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR', status: 400 }));
    expect(() => controller.list(reqOf({ params: { sessionId: '00000000-0000-4000-8000-000000000000' }, token: DEVICE }), resOf().res))
      .toThrowError(expect.objectContaining({ code: 'SESSION_NOT_FOUND', status: 404 }));
    const legacy = seedSession(null);
    expect(() => controller.list(reqOf({ params: { sessionId: legacy.id }, token: DEVICE }), resOf().res))
      .toThrowError(expect.objectContaining({ code: 'SESSION_ACCESS_DENIED', status: 403 }));
  });

  it('detail：无令牌 → 403；非法 id 参数 → 400', async () => {
    const s = seedSession();
    const seeded = await seedArtifact({ sessionId: s.id });
    await expect(controller.detail(reqOf({ params: { sessionId: s.id, id: seeded.resultId } }), resOf().res))
      .rejects.toMatchObject({ code: 'SESSION_ACCESS_DENIED', status: 403 });
    await expect(controller.detail(reqOf({ params: { sessionId: s.id, id: '' }, token: DEVICE }), resOf().res))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR', status: 400 });
  });

  it('detail：越界 400 / 缺失 404 / 超限 413 三档映射', async () => {
    const s = seedSession();
    const escape = await seedArtifact({ sessionId: s.id, artifactPath: '../escape-round14.json' });
    await expect(controller.detail(reqOf({ params: { sessionId: s.id, id: escape.resultId }, token: DEVICE }), resOf().res))
      .rejects.toMatchObject({ code: 'ARTIFACT_PATH_ESCAPE', status: 400 });
    const missing = await seedArtifact({ sessionId: s.id, artifactPath: '.artifacts/missing-round14.json' });
    await expect(controller.detail(reqOf({ params: { sessionId: s.id, id: missing.resultId }, token: DEVICE }), resOf().res))
      .rejects.toMatchObject({ code: 'ARTIFACT_NOT_FOUND', status: 404 });
    await sparseFile('.artifacts/big-round14.json', MAX_ARTIFACT_READ_BYTES + 1);
    const big = await seedArtifact({ sessionId: s.id, artifactPath: '.artifacts/big-round14.json' });
    await expect(controller.detail(reqOf({ params: { sessionId: s.id, id: big.resultId }, token: DEVICE }), resOf().res))
      .rejects.toMatchObject({ code: 'ARTIFACT_TOO_LARGE', status: 413 });
  });

  it('R14-C2 三个制品错码登记进 ErrorCode（knownCode=true 且 statusForCode 可用）', () => {
    for (const code of ['ARTIFACT_NOT_FOUND', 'ARTIFACT_PATH_ESCAPE', 'ARTIFACT_TOO_LARGE']) {
      expect(isKnownErrorCode(code)).toBe(true);
    }
    expect(new AppError('ARTIFACT_NOT_FOUND', 'x').status).toBe(404);
    expect(new AppError('ARTIFACT_PATH_ESCAPE', 'x').status).toBe(400);
    expect(new AppError('ARTIFACT_TOO_LARGE', 'x').status).toBe(413);
  });
});

describe('R14-C3 路由接线：异步 detail 错误经统一错误壳返回', () => {
  function buildApp(): express.Express {
    const app = express();
    app.use('/api/v1', createArtifactsRoutes({ artifacts: controller }));
    app.use(errorHandler);
    return app;
  }

  it('GET 列表：带令牌 200；无令牌 403 JSON 错误壳', async () => {
    const s = seedSession();
    await seedArtifact({ sessionId: s.id });
    const app = buildApp();
    const ok = await request(app).get(`/api/v1/sessions/${s.id}/artifacts`).set('X-Device-Token', DEVICE);
    expect(ok.status).toBe(200);
    expect(ok.body.artifacts).toHaveLength(1);
    const deny = await request(app).get(`/api/v1/sessions/${s.id}/artifacts`);
    expect(deny.status).toBe(403);
    expect(deny.body.error.code).toBe('SESSION_ACCESS_DENIED');
  });

  it('GET detail：越界 400 ARTIFACT_PATH_ESCAPE；缺失 404 ARTIFACT_NOT_FOUND', async () => {
    const s = seedSession();
    const escape = await seedArtifact({ sessionId: s.id, artifactPath: '../escape-http.json' });
    const missing = await seedArtifact({ sessionId: s.id, artifactPath: '.artifacts/missing-http.json' });
    const app = buildApp();
    const r1 = await request(app).get(`/api/v1/sessions/${s.id}/artifacts/${escape.resultId}`).set('X-Device-Token', DEVICE);
    expect(r1.status).toBe(400);
    expect(r1.body.error.code).toBe('ARTIFACT_PATH_ESCAPE');
    const r2 = await request(app).get(`/api/v1/sessions/${s.id}/artifacts/${missing.resultId}`).set('X-Device-Token', DEVICE);
    expect(r2.status).toBe(404);
    expect(r2.body.error.code).toBe('ARTIFACT_NOT_FOUND');
  });
});
