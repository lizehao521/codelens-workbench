/**
 * R25-C3 · CheckpointService.prune() 显式上限语义判据（0 = 不限 / 负数不越界）
 *
 * 诊断（轮 25 · 显式 opts 语义与注释相反）：
 *   prune() 注释写「…0 = 不限；显式 opts 优先」，但显式传 0 时 overflow = runs.length - 0 → 全部 run 被淘汰；
 *   传负数时 overflow = runs.length + 1 → 循环读到 runs[i] 为 undefined → runs[i]!.run_id TypeError。
 *   配置路径（retentionMaxRuns=0）走 resolveRetentionLimits → Infinity 是对的，只有显式 opts 这条路漏了。
 *
 * 判据：
 *   1) prune({ maxRuns: 0 }) → 不淘汰（与「0 = 不限」一致）；
 *   2) prune({ maxRuns: -1 }) → 不抛错且不淘汰；
 *   3) prune({ maxBytes: 0 }) → 字节维同样 0 = 不限（不淘汰）；
 *   4) prune({ maxRuns: 1 }) → 仍按上限保留最新 1 个 run（正数语义不变）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { CheckpointService } from '../src/services/tx/checkpoint.service.js';

let db: Db;
let base: string;
let workspace: string;
const SESSION = 'se_prune_explicit';

beforeEach(async () => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  base = await mkdtemp(path.join(tmpdir(), 'codelens-prune-explicit-'));
  workspace = path.join(base, 'ws');
  await mkdir(workspace, { recursive: true });
});

afterEach(async () => {
  db.close();
  await rm(base, { recursive: true, force: true });
});

function makeService(): CheckpointService {
  return new CheckpointService({
    db,
    sandboxRoot: workspace,
    enabled: true,
    maxFiles: 0,
    maxBytes: 0,
    blobRoot: path.join(base, 'blobs'),
  });
}

async function captureRuns(service: CheckpointService, n: number): Promise<void> {
  for (let i = 0; i < n; i += 1) {
    await writeFile(path.join(workspace, 'f.txt'), `v${i}\n`, 'utf8');
    await service.capture(SESSION, { files: ['f.txt'], runId: `run_${String(i).padStart(2, '0')}`, step: 1 });
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}

function statusByRun(runId: string): string | undefined {
  return db.get<{ status: string }>(
    "SELECT status FROM workspace_checkpoints WHERE run_id = ? AND status IN ('active','pruned') ORDER BY created_at ASC LIMIT 1",
    [runId],
  )?.status;
}

describe('R25-C3 · prune() 显式上限语义（0 = 不限 / 负数不越界）', () => {
  it('prune({ maxRuns: 0 }) → 0 = 不限（不淘汰）', async () => {
    const service = makeService();
    await captureRuns(service, 2);
    const result = await service.prune({ maxRuns: 0 });
    expect(result.evictedRuns).toEqual([]);
    expect(statusByRun('run_00')).toBe('active');
    expect(statusByRun('run_01')).toBe('active');
  });

  it('prune({ maxRuns: -1 }) → 不抛错且不淘汰（旧实现越界读 undefined.run_id 抛 TypeError）', async () => {
    const service = makeService();
    await captureRuns(service, 2);
    const result = await service.prune({ maxRuns: -1 });
    expect(result.evictedRuns).toEqual([]);
    expect(statusByRun('run_00')).toBe('active');
  });

  it('prune({ maxBytes: 0 }) → 字节维 0 = 不限（不淘汰）', async () => {
    const service = makeService();
    await captureRuns(service, 2);
    const result = await service.prune({ maxBytes: 0 });
    expect(result.evictedRuns).toEqual([]);
    expect(statusByRun('run_01')).toBe('active');
  });

  it('prune({ maxRuns: 1 }) → 正数语义不变（保留最新 1 个 run）', async () => {
    const service = makeService();
    await captureRuns(service, 2);
    const result = await service.prune({ maxRuns: 1 });
    expect(result.evictedRuns).toEqual(['run_00']);
    expect(statusByRun('run_00')).toBe('pruned');
    expect(statusByRun('run_01')).toBe('active');
  });
});
