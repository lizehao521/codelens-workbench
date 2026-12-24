/**
 * R22-C2 · 逐代 diff 统计端点（接线单：generation-diff-readback → HTTP 入口）。
 *
 * 诊断（轮 22 · 方向一「接线审使用」）：
 *   `server/src/services/rsi/generation-diff-readback.ts`（面向统计的只读回读）在
 *   `--refs=generation-diff-readback` 下只有自身测试引用 → 账本状态「仅库内」。
 *   给它一个真实入口：`GET /api/v1/rsi/product/generation-diff?session=`（只读、不建表）。
 *
 * 三条硬约束（来自 readback 文件头，判据逐条钉住）：
 *   ① 不建表：表缺失返回空读数（rows: [] + summary 全 0），且 sqlite_master 仍无该表；
 *   ② 不虚构：无行不编造 not_attempted；行级 status 原样透出（不折叠）；
 *   ③ 只读：调用前后数据行数不变。
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createRuntime, type Runtime } from '../src/runtime.js';
import { ensureDiffTable } from '../src/services/rsi/generation-diff.schema.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SESSION_ID = 'sess-gen-diff-001';
const OTHER_SESSION = 'sess-gen-diff-other';

let runtime: Runtime;
let server: http.Server;
let base: string;
let tmpRoot: string;

beforeEach(async () => {
  tmpRoot = mkdtempSync(path.join(tmpdir(), 'codelens-gendiff-'));
  runtime = createRuntime({ dbPath: path.join(tmpRoot, 'gendiff.db') });
  const app = createApp({ runtime, autoStartModelSync: false });
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const now = Date.now();
  for (const id of [SESSION_ID, OTHER_SESSION]) {
    runtime.db.run(
      `INSERT INTO sessions (id, title, provider, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
      [id, 'generation-diff', 'custom', 'm', now, now],
    );
  }
});

afterEach(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
  await runtime.close();
  rmSync(tmpRoot, { recursive: true, force: true });
});

async function call(url: string): Promise<{ status: number; body: any }> {
  const res = await fetch(`${base}${url}`);
  const body = await res.json();
  return { status: res.status, body };
}

function diffTableExists(): boolean {
  const row = runtime.db.get<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'rsi_generation_diff'`,
  );
  return row !== undefined;
}

function insertDiffRow(opts: {
  runId: number;
  sessionId?: string;
  generation: number;
  status: 'complete' | 'partial' | 'unavailable' | 'not_attempted';
  textTruncated?: number;
  coveredWrites?: number;
  invalidArgsCount?: number;
  metadataOnly?: number;
  blindSpotsJson?: string | null;
  origin?: string | null;
}): void {
  const now = Date.now();
  runtime.db.run(
    `INSERT INTO rsi_generation_diff
       (policy_rsi_run_id, session_id, generation, status, text_bytes, text_truncated,
        covered_writes, blind_spots_json, invalid_args_count, metadata_only, origin, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      opts.runId,
      opts.sessionId ?? SESSION_ID,
      opts.generation,
      opts.status,
      128,
      opts.textTruncated ?? 0,
      opts.coveredWrites ?? 0,
      opts.blindSpotsJson ?? null,
      opts.invalidArgsCount ?? 0,
      opts.metadataOnly ?? 0,
      opts.origin ?? null,
      now,
      now,
    ],
  );
}

describe('GET /api/v1/rsi/product/generation-diff', () => {
  it('缺 session → 400 MISSING_SESSION', async () => {
    const { status, body } = await call('/api/v1/rsi/product/generation-diff');
    expect(status).toBe(400);
    expect(body.error.code).toBe('MISSING_SESSION');
  });

  it('表不存在 → 200 空读数（rows=[]、summary 全 0），且不建表', async () => {
    expect(diffTableExists()).toBe(false);
    const { status, body } = await call(
      `/api/v1/rsi/product/generation-diff?session=${SESSION_ID}`,
    );
    expect(status).toBe(200);
    expect(body.sessionId).toBe(SESSION_ID);
    expect(body.rows).toEqual([]);
    expect(body.summary).toMatchObject({
      recordedGenerations: 0,
      completeCount: 0,
      partialCount: 0,
      unavailableCount: 0,
      notAttemptedCount: 0,
      truncatedCount: 0,
      coveredWritesSum: 0,
    });
    // 硬约束①：只读回读不得 lazy 建表
    expect(diffTableExists()).toBe(false);
  });

  it('有行 → 行级不折叠 status，按 generation 升序；summary 聚合逐项正确；会话隔离', async () => {
    ensureDiffTable(runtime.db);
    insertDiffRow({ runId: 11, generation: 2, status: 'partial', coveredWrites: 3, blindSpotsJson: '["sys_exec:node"]', invalidArgsCount: 1 });
    insertDiffRow({ runId: 10, generation: 1, status: 'complete', textTruncated: 1, coveredWrites: 5, blindSpotsJson: '["a","b"]' });
    insertDiffRow({ runId: 12, generation: 3, status: 'unavailable', metadataOnly: 1 });
    insertDiffRow({ runId: 13, sessionId: OTHER_SESSION, generation: 1, status: 'complete', coveredWrites: 99 });

    const { status, body } = await call(
      `/api/v1/rsi/product/generation-diff?session=${SESSION_ID}`,
    );
    expect(status).toBe(200);
    expect(body.rows.map((r: any) => r.generation)).toEqual([1, 2, 3]);
    expect(body.rows.map((r: any) => r.status)).toEqual(['complete', 'partial', 'unavailable']);
    expect(body.rows[0]).toMatchObject({ textTruncated: true, coveredWrites: 5, blindSpotsCount: 2 });
    expect(body.rows[1]).toMatchObject({ coveredWrites: 3, invalidArgsCount: 1, blindSpotsCount: 1 });
    expect(body.summary).toEqual({
      recordedGenerations: 3,
      completeCount: 1,
      partialCount: 1,
      unavailableCount: 1,
      notAttemptedCount: 0,
      truncatedCount: 1,
      metadataOnlyCount: 1,
      coveredWritesSum: 8,
      invalidArgsCountSum: 1,
      blindSpotsSum: 3,
    });
  });

  it('接线：update-read.service 生产导入 generation-diff-readback（不再是仅库内）', () => {
    const src = readFileSync(
      path.join(here, '..', 'src', 'services', 'agent', 'update-read.service.ts'),
      'utf8',
    );
    expect(src).toContain('generation-diff-readback.js');
  });
});
