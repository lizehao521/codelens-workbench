/**
 * R127 判据（双根因修复的回归面）：
 *
 * A. checkpoint 点名路径的绝对路径归一（R127-C1，与 R120-C2/R124-C1 根解析同族）：
 *    - 根**之内**的绝对路径 → 正常捕获（旧行为：一律抛「只接受相对路径」，写前快照被无谓拒绝）；
 *    - 根**之外**的绝对路径 → 抛错且原因说「越出工作区」（旧行为：同样误导性文案）。
 *    来源：codelens-8080.log 实测「[checkpoint] 快照捕获失败…只接受相对路径
 *    C:\Users\Admin\Desktop\codelens-wt-a\docs\review\_r124_dogfood.mjs」。
 *
 * B. 测试进程禁写生产缺陷账本（R127-C2）：
 *    全量回归用 `upstreamTimeoutMs:1000` + `fake.listen(0)` 假上游制造的超时缺陷曾直接
 *    写入生产 `.self-upgrade/backlog.json`（取证：336 条「在 1s 内」+ 334 个不同随机端口）。
 *    判据：NODE_ENV=test / VITEST 置位且未注入 CODELENS_DEFECT_BACKLOG 时，
 *    目标 = 生产默认路径 → 跳过；注入或显式临时路径 → 不受影响；生产进程 → 不受影响。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { CheckpointPathError, CheckpointService } from '../src/services/tx/checkpoint.service.js';
import { writeToBacklog } from '../src/services/rsi/defect-registrar.js';
import { isTestProcessLedgerSkip } from '../src/services/rsi/defect-ledger-guard.js';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const SERVER = path.resolve(HERE, '..');
/** 与 defect-registrar.defaultBacklogPath 缺省分支同式的生产路径。 */
const PROD_BACKLOG = path.resolve(SERVER, '..', '.self-upgrade', 'backlog.json');

const SESSION = 'se_ckpt_abs';
const TMP_PREFIX = path.join(tmpdir(), 'codelens-ckpt-abs-');

let db: Db;
let base: string;
let workspace: string;
let blobRoot: string;

function makeService(): CheckpointService {
  return new CheckpointService({
    db,
    sandboxRoot: workspace,
    enabled: true,
    maxFiles: 0,
    maxBytes: 0,
    blobRoot,
  });
}

beforeEach(async () => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  base = await mkdtemp(TMP_PREFIX);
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

describe('A. checkpoint 点名绝对路径 — 区内接受 / 区外拒绝（R127-C1）', () => {
  it('根之内的绝对路径 → 正常捕获，清单落相对路径', async () => {
    await mkdir(path.join(workspace, 'docs'), { recursive: true });
    await writeFile(path.join(workspace, 'docs', 'a.mjs'), 'x', 'utf8');
    const svc = makeService();

    const summary = await svc.capture(SESSION, {
      files: [path.join(workspace, 'docs', 'a.mjs')],
    });
    expect(summary.fileCount).toBe(1);
    const row = db.get<{ manifest_json: string }>('SELECT manifest_json FROM workspace_checkpoints WHERE id = ?', [summary.id]);
    expect(row).toBeTruthy();
    expect(JSON.parse(row!.manifest_json).map((m: { relPath: string }) => m.relPath)).toEqual(['docs/a.mjs']);
  });

  it('盘符大小写不一致的区内绝对路径 → 仍接受（path.resolve 归一）', async () => {
    await writeFile(path.join(workspace, 'b.txt'), 'y', 'utf8');
    const svc = makeService();
    const abs = path.join(workspace, 'b.txt');
    const flipped = (abs[0] === abs[0].toUpperCase() ? abs[0].toLowerCase() : abs[0].toUpperCase()) + abs.slice(1);
    const summary = await svc.capture(SESSION, { files: [flipped] });
    expect(summary.fileCount).toBe(1);
  });

  it('根之外的绝对路径 → 抛 CheckpointPathError，原因说「越出工作区」而非「只接受相对路径」', async () => {
    const svc = makeService();
    await expect(svc.capture(SESSION, { files: [path.join(base, 'outside', 'c.txt')] })).rejects.toThrow(CheckpointPathError);
    await expect(svc.capture(SESSION, { files: [path.join(base, 'outside', 'c.txt')] })).rejects.toThrow(/越出工作区/);
  });

  it('既有契约不回归：`..` 穿越相对路径仍被拒绝', async () => {
    const svc = makeService();
    await expect(svc.capture(SESSION, { files: ['../escape.txt'] })).rejects.toThrow(/"\.\." 段/);
  });
});

describe('B. 测试进程禁写生产缺陷账本（R127-C2）', () => {
  it('NODE_ENV=test + 生产默认路径 + 无注入 → 跳过', () => {
    expect(isTestProcessLedgerSkip(PROD_BACKLOG, { NODE_ENV: 'test' })).toBe(true);
  });

  it('VITEST 置位（宿主 NODE_ENV=development 的全量回归形态）→ 跳过', () => {
    expect(isTestProcessLedgerSkip(PROD_BACKLOG, { NODE_ENV: 'development', VITEST: 'true' })).toBe(true);
  });

  it('测试进程但注入了 CODELENS_DEFECT_BACKLOG → 不跳过（判据注入通道保持可用）', () => {
    expect(
      isTestProcessLedgerSkip(PROD_BACKLOG, { NODE_ENV: 'test', CODELENS_DEFECT_BACKLOG: '/tmp/x.json' }),
    ).toBe(false);
  });

  it('测试进程写显式临时路径 → 不跳过', async () => {
    const tmpLedger = path.join(await mkdtemp(path.join(tmpdir(), 'codelens-ledger-')), 'backlog.json');
    expect(isTestProcessLedgerSkip(tmpLedger, { VITEST: 'true' })).toBe(false);
    // 行为面：writeToBacklog 对显式临时路径照常写入（即便在生产判据里被调用）
    const written = writeToBacklog(
      [{
        id: 'd1', source: 'error' as const, severity: 'high' as const,
        symptom: 's', location: 'run', evidence: 'UPSTREAM_TIMEOUT: x',
        agentActionable: true, at: Date.now(), dedupKey: 'k-r127',
      }],
      tmpLedger,
    );
    expect(written.length).toBe(1);
  });

  it('生产进程（NODE_ENV=development 且无 VITEST）+ 生产路径 → 不跳过', () => {
    expect(isTestProcessLedgerSkip(PROD_BACKLOG, { NODE_ENV: 'development' })).toBe(false);
  });

  it('端到端：测试进程调用 writeToBacklog（默认路径）不得写入生产账本', () => {
    // 本文件运行于 vitest 进程（VITEST 置位）：默认路径必须被闸拦下。
    const written = writeToBacklog([{
      id: 'd-r127-e2e', source: 'error' as const, severity: 'high' as const,
      symptom: 'R127 隔离判据探针', location: 'run', evidence: 'UPSTREAM_TIMEOUT: 隔离探针',
      agentActionable: true, at: Date.now(), dedupKey: 'r127-isolation-probe',
    }]);
    expect(written).toEqual([]);
  });
});
