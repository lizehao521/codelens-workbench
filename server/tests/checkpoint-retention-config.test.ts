/**
 * R24-C16 · CHECKPOINT_MAX_RUNS / CHECKPOINT_RETENTION_MB 配置接线判据
 *
 * 诊断（轮 24 · 配置空转）：
 *   env.ts 解析并映射 checkpointMaxRuns / checkpointRetentionMb（README 已文档化，0 = 不限），
 *   但全仓 0 消费：runtime.ts 构造 CheckpointService 未传；prune() 硬编码 20 run / 200 MB。
 *   用户改 env 无效 → 「文档写了 ≠ 运行时生效」。
 *
 * 判据：
 *   1) retentionMaxRuns 生效：配置 1 → prune() 无参时只留最新 1 个 run；
 *   2) 0 = 不限（README 口径）：retentionMaxRuns/Mb = 0 → 不淘汰；
 *   3) 缺省（不传）保持 20 run 旧行为（21 run → 淘汰最老 1 个）；
 *   4) retentionMaxMb 按 MB 换算（极小上限 → 全部淘汰）；
 *   5) runtime.ts 真的把 config.checkpointMaxRuns / checkpointRetentionMb 传进 CheckpointService。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { CheckpointService } from '../src/services/tx/checkpoint.service.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(here, '..');

let db: Db;
let base: string;
let workspace: string;
const SESSION = 'se_retention';

beforeEach(async () => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  base = await mkdtemp(path.join(tmpdir(), 'codelens-retention-'));
  workspace = path.join(base, 'ws');
  await mkdir(workspace, { recursive: true });
});

afterEach(async () => {
  db.close();
  await rm(base, { recursive: true, force: true });
});

function makeService(extra: { retentionMaxRuns?: number; retentionMaxMb?: number } = {}): CheckpointService {
  return new CheckpointService({
    db,
    sandboxRoot: workspace,
    enabled: true,
    maxFiles: 0,
    maxBytes: 0,
    blobRoot: path.join(base, 'blobs'),
    ...extra,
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
    'SELECT status FROM workspace_checkpoints WHERE run_id = ? ORDER BY created_at ASC LIMIT 1',
    [runId],
  )?.status;
}

describe('R24-C16 · 检查点保留策略配置接线（CHECKPOINT_MAX_RUNS / CHECKPOINT_RETENTION_MB）', () => {
  it('retentionMaxRuns=1：prune() 无参时按配置只保留最新 run', async () => {
    const service = makeService({ retentionMaxRuns: 1 });
    await captureRuns(service, 3);
    const result = await service.prune();
    expect(result.evictedRuns).toEqual(['run_00', 'run_01']);
    expect(statusByRun('run_00')).toBe('pruned');
    expect(statusByRun('run_01')).toBe('pruned');
    expect(statusByRun('run_02')).toBe('active');
  });

  it('0 = 不限（README 口径）：retentionMaxRuns=0 且 retentionMaxMb=0 时不淘汰', async () => {
    const service = makeService({ retentionMaxRuns: 0, retentionMaxMb: 0 });
    await captureRuns(service, 2);
    const result = await service.prune();
    expect(result.evictedRuns).toEqual([]);
    expect(statusByRun('run_00')).toBe('active');
    expect(statusByRun('run_01')).toBe('active');
  });

  it('缺省不传：保持 20 run 旧行为（21 run → 淘汰最老 1 个）', async () => {
    const service = makeService();
    await captureRuns(service, 21);
    const result = await service.prune();
    expect(result.evictedRuns).toEqual(['run_00']);
    expect(statusByRun('run_00')).toBe('pruned');
    expect(statusByRun('run_20')).toBe('active');
  });

  it('retentionMaxMb 按 MB 换算：极小上限 → 全部淘汰（与字节口径一致）', async () => {
    const service = makeService({ retentionMaxRuns: 0, retentionMaxMb: 0.000001 });
    await captureRuns(service, 2);
    const result = await service.prune();
    expect(result.evictedRuns.length).toBe(2);
  });

  it('runtime.ts 把 config.checkpointMaxRuns / checkpointRetentionMb 传进 CheckpointService（配置真接线）', () => {
    const runtime = readFileSync(path.join(serverRoot, 'src/runtime.ts'), 'utf8');
    expect(runtime).toContain('retentionMaxRuns: config.checkpointMaxRuns');
    expect(runtime).toContain('retentionMaxMb: config.checkpointRetentionMb');
    const env = readFileSync(path.join(serverRoot, 'src/config/env.ts'), 'utf8');
    expect(env).toContain('checkpointMaxRuns: env.CHECKPOINT_MAX_RUNS');
    expect(env).toContain('checkpointRetentionMb: env.CHECKPOINT_RETENTION_MB');
  });
});
