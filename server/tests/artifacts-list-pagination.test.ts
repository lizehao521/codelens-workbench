/**
 * 判据 · artifacts 列表分页（R29-C2 · D-01）。
 *
 * D-01 裁决复核：v4 下找「向后兼容」分页方案 —— 只加可选查询参数 + 追加响应字段
 * （sessionId / artifacts 语义不变），默认 limit=200（默认值即契约）+ total/hasMore。
 * 本文件钉住：
 *  1. 缺省：全量返回（≤200 时行为与旧响应字段完全一致）+ total/limit/offset/hasMore；
 *  2. limit/offset 切片正确、跨页拼接等于全量顺序、hasMore 真值；
 *  3. offset 越界 → 空页 + hasMore=false；
 *  4. 非法参数（limit=0 / 501 / abc / 1.5；offset=-1 / abc）→ 400 VALIDATION_ERROR（fail-closed）。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/artifacts-list-pagination.test.ts
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import type { Request, Response } from 'express';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { SessionRepository } from '../src/services/memory/session.repository.js';
import { ToolCallRepository } from '../src/services/memory/tool-call.repository.js';
import { ToolResultRepository } from '../src/services/memory/tool-result.repository.js';
import { ArtifactService } from '../src/services/artifacts/artifact.service.js';
import {
  ARTIFACT_LIST_LIMIT_DEFAULT,
  ArtifactsController,
} from '../src/controllers/artifacts.controller.js';
import { sha256Hex } from '../src/utils/hash.js';

const DEVICE = 'device-token-r29';
let db: Db;
let sessions: SessionRepository;
let controller: ArtifactsController;

function reqOf(opts: {
  sessionId?: string;
  query?: Record<string, unknown>;
  token?: string;
}): Request {
  return {
    params: { sessionId: opts.sessionId ?? '' },
    query: opts.query ?? {},
    body: {},
    header: (name: string) => (name.toLowerCase() === 'x-device-token' ? opts.token : undefined),
  } as unknown as Request;
}

function resOf(): { res: Response; take: () => unknown } {
  let payload: unknown;
  const res = {
    json: (b: unknown) => {
      payload = b;
      return res;
    },
    status: () => res,
  } as unknown as Response;
  return { res, take: () => payload };
}

function seedSession(): string {
  const s = sessions.create({ provider: 'p', model: 'm', deviceTokenHash: sha256Hex(DEVICE) });
  return s.id;
}

function seedArtifacts(sessionId: string, n: number): void {
  const toolCalls = new ToolCallRepository(db);
  const toolResults = new ToolResultRepository(db);
  for (let i = 0; i < n; i += 1) {
    const call = toolCalls.insert({
      sessionId,
      messageId: null,
      callId: `call-r29-${i}`,
      toolName: 'fs.read',
      toolWireName: 'fs_read',
      displayName: '读取文件',
      category: 'file',
      source: 'builtin',
      risk: 'low',
      approvalMode: 'none',
      channel: 'react',
      iteration: 0,
      argsJson: '{}',
      argsDigest: 'digest',
    });
    toolResults.insert({
      toolCallId: call.id,
      inlinePreview: 'x',
      artifactPath: `.artifacts/r29-${i}.json`,
      bytes: 10,
      truncated: false,
      sha256: null,
    });
  }
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  sessions = new SessionRepository(db);
  const toolResults = new ToolResultRepository(db);
  controller = new ArtifactsController(
    sessions,
    new ArtifactService(toolResults, path.join(os.tmpdir(), 'codelens-r29-artifacts')),
  );
});

afterEach(() => {
  db.close();
});

interface ListBody {
  sessionId: string;
  artifacts: Array<{ id: string; path: string }>;
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

function listBody(sessionId: string, query: Record<string, unknown> = {}): ListBody {
  const out = resOf();
  controller.list(reqOf({ sessionId, query, token: DEVICE }), out.res);
  return out.take() as ListBody;
}

describe('R29-C2 · artifacts 列表可选分页（D-01）', () => {
  it('缺省：返回全量 + total/limit/offset/hasMore（limit 缺省 200）', () => {
    const sid = seedSession();
    seedArtifacts(sid, 3);
    const body = listBody(sid);
    expect(body.sessionId).toBe(sid);
    expect(body.artifacts).toHaveLength(3);
    expect(body.total).toBe(3);
    expect(body.limit).toBe(ARTIFACT_LIST_LIMIT_DEFAULT);
    expect(body.offset).toBe(0);
    expect(body.hasMore).toBe(false);
  });

  it('limit / offset 切片正确：跨页拼接等于全量顺序，hasMore 真值', () => {
    const sid = seedSession();
    seedArtifacts(sid, 5);
    const all = listBody(sid).artifacts.map((a) => a.id);

    const p1 = listBody(sid, { limit: '2' });
    expect(p1.artifacts).toHaveLength(2);
    expect(p1.total).toBe(5);
    expect(p1.limit).toBe(2);
    expect(p1.offset).toBe(0);
    expect(p1.hasMore).toBe(true);

    const p2 = listBody(sid, { limit: '2', offset: '2' });
    expect(p2.artifacts).toHaveLength(2);
    expect(p2.hasMore).toBe(true);

    const p3 = listBody(sid, { limit: '2', offset: '4' });
    expect(p3.artifacts).toHaveLength(1);
    expect(p3.hasMore).toBe(false);

    expect([...p1.artifacts, ...p2.artifacts, ...p3.artifacts].map((a) => a.id)).toEqual(all);
  });

  it('offset 越界 → 空页 + hasMore=false（不抛错）', () => {
    const sid = seedSession();
    seedArtifacts(sid, 2);
    const body = listBody(sid, { offset: '999' });
    expect(body.artifacts).toEqual([]);
    expect(body.total).toBe(2);
    expect(body.hasMore).toBe(false);
  });

  it.each([
    ['limit=0', { limit: '0' }],
    ['limit=501', { limit: '501' }],
    ['limit=abc', { limit: 'abc' }],
    ['limit=1.5', { limit: '1.5' }],
    ['offset=-1', { offset: '-1' }],
    ['offset=abc', { offset: 'abc' }],
  ])('非法分页参数 %s → 400 VALIDATION_ERROR', (_label, query) => {
    const sid = seedSession();
    seedArtifacts(sid, 1);
    expect(() => listBody(sid, query)).toThrowError(
      expect.objectContaining({ code: 'VALIDATION_ERROR', status: 400 }),
    );
  });

  it('归属校验先于分页参数校验：无令牌 + 非法 limit → 403（不泄露参数校验细节）', () => {
    const sid = seedSession();
    const out = resOf();
    expect(() =>
      controller.list(reqOf({ sessionId: sid, query: { limit: 'abc' } }), out.res),
    ).toThrowError(expect.objectContaining({ code: 'SESSION_ACCESS_DENIED', status: 403 }));
  });
});
