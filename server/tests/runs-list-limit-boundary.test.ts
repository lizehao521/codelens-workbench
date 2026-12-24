/**
 * 判据 · runs 列表 limit 数值边界（R38-C1 · 修复）。
 *
 * 背景：`GET /api/v1/runs?sessionId=&limit=` 把 `Number(req.query.limit)` 直接交给
 * `RunStateService.list` → `SELECT ... LIMIT ?`。SQLite 的 LIMIT 只接受整数：
 * 小数（`?limit=2.5`）会抛 `datatype mismatch` → 未捕获 → HTTP 500。
 *
 * 期望口径（与 judge/policy 列表同款）：非整数按 Math.trunc 截断后夹到 [1, 200]；
 * 非正 / 非有限 / 非数字回落默认 50。service 层自带防御，内部调用直传小数也不抛。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/runs-list-limit-boundary.test.ts
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { SessionRepository } from '../src/services/memory/session.repository.js';
import { RunStateService } from '../src/services/agent/run-state.service.js';
import { RunsController } from '../src/controllers/runs.controller.js';
import { sha256Hex } from '../src/utils/hash.js';

const TOKEN = 'dt_r38_limit_token';

let db: Db;
let sessions: SessionRepository;
let runs: RunStateService;
let controller: RunsController;
let sessionId: string;

function mockRes() {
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

function mockReq(query: Record<string, unknown>) {
  return {
    params: {},
    query,
    body: {},
    header(name: string) {
      return name.toLowerCase() === 'x-device-token' ? TOKEN : undefined;
    },
  } as never;
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  sessions = new SessionRepository(db);
  sessionId = sessions.create({ provider: 'p', model: 'm', deviceTokenHash: sha256Hex(TOKEN) }).id;
  runs = new RunStateService(db);
  for (const runId of ['run-1', 'run-2', 'run-3']) {
    runs.start({ runId, sessionId, provider: 'p', model: 'm', channel: null });
  }
  // list() 只依赖 runs + sessions；checkpoints / resumeService 本文件用不到。
  controller = new RunsController(runs, null as never, null as never, sessions);
});

afterEach(() => {
  db.close();
});

describe('runs 列表 limit 数值边界（R38-C1）', () => {
  it('limit=2.5 → 200 且按整数截断为 2（此前 SQLite datatype mismatch → 500）', () => {
    const res = mockRes();
    controller.list(mockReq({ sessionId, limit: '2.5' }), res);
    expect(res.statusCode).toBe(200);
    expect((res.body as { runs: unknown[] }).runs).toHaveLength(2);
  });

  it('limit=0.5 → 下界夹取为 1', () => {
    const res = mockRes();
    controller.list(mockReq({ sessionId, limit: '0.5' }), res);
    expect(res.statusCode).toBe(200);
    expect((res.body as { runs: unknown[] }).runs).toHaveLength(1);
  });

  it('limit=abc / 0 / -5 / Infinity → 回落默认 50（不抛错、全量返回）', () => {
    for (const bad of ['abc', '0', '-5', 'Infinity']) {
      const res = mockRes();
      controller.list(mockReq({ sessionId, limit: bad }), res);
      expect(res.statusCode).toBe(200);
      expect((res.body as { runs: unknown[] }).runs).toHaveLength(3);
    }
  });

  it('limit=999 夹到上限 200；缺省 limit 走默认 50（均不抛错）', () => {
    const big = mockRes();
    controller.list(mockReq({ sessionId, limit: '999' }), big);
    expect(big.statusCode).toBe(200);
    expect((big.body as { runs: unknown[] }).runs).toHaveLength(3);

    const none = mockRes();
    controller.list(mockReq({ sessionId }), none);
    expect(none.statusCode).toBe(200);
    expect((none.body as { runs: unknown[] }).runs).toHaveLength(3);
  });

  it('RunStateService.list 内部防御：直传 2.5 截断为 2，NaN 回落 50，-1 夹到 1', () => {
    expect(runs.list(sessionId, 2.5)).toHaveLength(2);
    expect(runs.list(sessionId, Number.NaN)).toHaveLength(3);
    expect(runs.list(sessionId, -1)).toHaveLength(1);
  });
});
