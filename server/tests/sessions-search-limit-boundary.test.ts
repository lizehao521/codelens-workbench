/**
 * 判据 · 跨会话检索 limit 数值边界（R38-C2 · 修复）。
 *
 * 背景：`GET /api/v1/sessions/search?q=&limit=` 把 `Number(req.query.limit)` 直接交给
 * `searchSessions` → `LIMIT ?`。SQLite 的 LIMIT 只接受整数：小数（`?limit=2.5`）会抛
 * `datatype mismatch`，而 searchSessions 的降级 catch 把它当「检索失败」吞掉 →
 * 接口静默返回 `[]`（200），搜索看起来「没命中」，实际是参数把 SQL 打挂了。
 *
 * 期望口径：非整数按 Math.trunc 截断后夹到 [1, 20]；非正 / 非有限 / 非数字回落默认 10
 * （与 runs / judge 列表同口径；旧实现 -3 夹到 1，属无判据依赖的边缘输入，本轮统一）。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/sessions-search-limit-boundary.test.ts
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { SessionRepository } from '../src/services/memory/session.repository.js';
import { MessageRepository } from '../src/services/memory/message.repository.js';
import { ToolCallRepository } from '../src/services/memory/tool-call.repository.js';
import { ApprovalRepository } from '../src/services/memory/approval.repository.js';
import { RecoveryService } from '../src/services/recovery.service.js';
import { SessionsController } from '../src/controllers/sessions.controller.js';
import { sha256Hex } from '../src/utils/hash.js';

const TOKEN = 'dt_r38_search_token';

let db: Db;
let controller: SessionsController;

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

function hitCount(res: { body: unknown }): number {
  return (res.body as { items: unknown[] }).items.length;
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  const sessions = new SessionRepository(db);
  const messages = new MessageRepository(db);
  controller = new SessionsController(
    sessions,
    messages,
    new ToolCallRepository(db),
    new ApprovalRepository(db),
    new RecoveryService(sessions),
  );
  // 两个会话各一条命中：limit 截断在「会话级去重之后」才可观察。
  for (const [title, content] of [['会话一', 'needle alpha 记录'], ['会话二', 'needle beta 记录']] as const) {
    const s = sessions.create({ provider: 'p', model: 'm', title, deviceTokenHash: sha256Hex(TOKEN) });
    messages.insert({ sessionId: s.id, role: 'user', content });
  }
});

afterEach(() => {
  db.close();
});

describe('跨会话检索 limit 数值边界（R38-C2）', () => {
  it('limit=2.5 → 截断为 2：返回 2 条命中（此前被 SQLite datatype mismatch 吞成空数组）', () => {
    const res = mockRes();
    controller.search(mockReq({ q: 'needle', limit: '2.5' }), res);
    expect(res.statusCode).toBe(200);
    expect(hitCount(res)).toBe(2);
  });

  it('limit=1.9 → 截断为 1：只返回 1 条命中', () => {
    const res = mockRes();
    controller.search(mockReq({ q: 'needle', limit: '1.9' }), res);
    expect(hitCount(res)).toBe(1);
  });

  it('limit=abc / Infinity → 回落默认 10；limit=0 维持旧口径回落默认 10', () => {
    for (const bad of ['abc', 'Infinity', '0']) {
      const res = mockRes();
      controller.search(mockReq({ q: 'needle', limit: bad }), res);
      expect(hitCount(res)).toBe(2);
    }
  });

  it('limit=-3 → 非正值回落默认 10（与 runs / judge 同口径，不把负数带进 SQL）', () => {
    const res = mockRes();
    controller.search(mockReq({ q: 'needle', limit: '-3' }), res);
    expect(hitCount(res)).toBe(2);
  });
});
