/**
 * 判据 · checkpoints pin 的「能力未启用」闸门（R29-C3 · 修复）。
 *
 * 背景：`CheckpointsController` 的 rollback / rollbackRun / getRun 都先判 `service.enabled`
 * → 409 CAPABILITY_DISABLED；唯独 `pin`（会改 DB 的保留位）没有这道闸 → 未启用时
 * 对一个不存在的 id 返回 404 CHECKPOINT_NOT_FOUND（语义误导：像是「快照不存在」，
 * 其实是「能力没开」）。本文件钉住 pin 与其它写端点同构的闸门顺序。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/checkpoints-pin-gate.test.ts
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { CheckpointService } from '../src/services/tx/checkpoint.service.js';
import { CheckpointsController } from '../src/controllers/checkpoints.controller.js';

const SESSION = 'se_pin_r29';
/** 与 tests/checkpoint.service.test.ts 同一套 mock：sha256('dt_test_token')。 */
const DEVICE_HASH = 'b2ddbe10d2db675725bc8330080c58597900f0e60ec3b4b01a4c919fc7b0025b';
const sessionsRepo = {
  get: (id: string) => ({ id, device_token_hash: DEVICE_HASH }),
  listIdsByDeviceTokenHash: () => [SESSION],
} as never;

let db: Db;
let base: string;
let workspace: string;
let blobRoot: string;

function makeService(enabled: boolean): CheckpointService {
  return new CheckpointService({ db, sandboxRoot: workspace, enabled, blobRoot });
}

function mockRes() {
  const res: { statusCode: number; body?: unknown; status: (c: number) => unknown; json: (b: unknown) => unknown } = {
    statusCode: 200,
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

beforeEach(async () => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  base = await mkdtemp(path.join(tmpdir(), 'codelens-ckpt-r29-'));
  workspace = path.join(base, 'workspace');
  blobRoot = path.join(base, 'blobs');
  await mkdir(workspace, { recursive: true });
  await mkdir(blobRoot, { recursive: true });
});

afterEach(() => {
  db.close();
  setImmediate(() => {
    try {
      rmSync(base, { recursive: true, force: true });
    } catch (err) {
      console.warn('[test-cleanup] 临时目录清理失败（不影响测试结论）:', err instanceof Error ? err.message : err);
    }
  });
});

describe('R29-C3 · checkpoints pin 能力闸门', () => {
  it('未启用：pin → 409 CAPABILITY_DISABLED（不是 404 CHECKPOINT_NOT_FOUND）', async () => {
    const controller = new CheckpointsController(makeService(false), sessionsRepo);
    const res = mockRes();
    controller.pin({ params: { id: 'cp_anything' }, headers: {} } as never, res as never);
    expect(res.statusCode).toBe(409);
    const body = res.body as { enabled: boolean; error: { code: string } };
    expect(body.enabled).toBe(false);
    expect(body.error.code).toBe('CAPABILITY_DISABLED');
  });

  it('启用：未知快照 id → 404 CHECKPOINT_NOT_FOUND（不回归）', async () => {
    const controller = new CheckpointsController(makeService(true), sessionsRepo);
    const res = mockRes();
    controller.pin(
      { params: { id: 'cp_nonexistent' }, headers: {}, header: () => 'dt_test_token' } as never,
      res as never,
    );
    expect(res.statusCode).toBe(404);
    expect((res.body as { error: { code: string } }).error.code).toBe('CHECKPOINT_NOT_FOUND');
  });

  it('启用：pin 真值 → 200 { ok:true, pinned:true }，可再取消 → pinned:false', async () => {
    await writeFile(path.join(workspace, 'a.txt'), 'hello', 'utf8');
    const svc = makeService(true);
    const summary = await svc.capture(SESSION);
    const controller = new CheckpointsController(svc, sessionsRepo);

    const on = mockRes();
    controller.pin(
      {
        params: { id: summary.id },
        headers: {},
        body: {},
        header: () => 'dt_test_token',
      } as never,
      on as never,
    );
    expect(on.statusCode).toBe(200);
    expect(on.body).toEqual({ ok: true, pinned: true });

    const off = mockRes();
    controller.pin(
      {
        params: { id: summary.id },
        headers: {},
        body: { pinned: false },
        header: () => 'dt_test_token',
      } as never,
      off as never,
    );
    expect(off.statusCode).toBe(200);
    expect(off.body).toEqual({ ok: true, pinned: false });
  });
});
