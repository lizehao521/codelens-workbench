/**
 * checkpoint.service.ts 实拆接线与错误类身份判据（批次 2.5）：
 *  - 错误类从原入口与新模块导入为同一引用，instanceof 不分裂；
 *  - 未启用拒绝、捕获→回滚、路径越界拒绝三条真实链路回归；
 *  - 静态契约（pin 签名）与行数瘦身达标。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { AppError } from '../src/utils/errors.js';
import {
  CheckpointService,
  CheckpointDisabledError as DisabledFromService,
  CheckpointNotFoundError as NotFoundFromService,
  CheckpointPathError as PathFromService,
  CheckpointManifestError as ManifestFromService,
} from '../src/services/tx/checkpoint.service.js';
import {
  CheckpointDisabledError as DisabledFromErrors,
  CheckpointNotFoundError as NotFoundFromErrors,
  CheckpointPathError as PathFromErrors,
  CheckpointManifestError as ManifestFromErrors,
} from '../src/services/tx/checkpoint-errors.js';

const REPO_ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const TX_DIR = path.join(REPO_ROOT, 'server', 'src', 'services', 'tx');
const SESSION = 'se_ckpt_split';

let db: Db;
let base: string;
let workspace: string;
let blobRoot: string;

function makeService(enabled = true): CheckpointService {
  return new CheckpointService({
    db,
    sandboxRoot: workspace,
    enabled,
    maxFiles: 0,
    maxBytes: 0,
    blobRoot,
  });
}

function checkerLines(relName: string): number {
  return readFileSync(path.join(TX_DIR, relName), 'utf8').split('\n').length;
}

beforeEach(async () => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  base = await mkdtemp(path.join(tmpdir(), 'codelens-ckpt-split-'));
  workspace = path.join(base, 'workspace');
  blobRoot = path.join(base, 'blobs');
  await mkdir(workspace, { recursive: true });
  await mkdir(blobRoot, { recursive: true });
});

afterEach(() => {
  db.close();
  try {
    rmSync(base, { recursive: true, force: true });
  } catch {
    // 临时目录清理失败不影响测试断言
  }
});

describe('checkpoint 错误类拆分身份', () => {
  it('4 个错误类两模块同一引用，instanceof AppError 与 code 保持不变', () => {
    expect(DisabledFromService).toBe(DisabledFromErrors);
    expect(NotFoundFromService).toBe(NotFoundFromErrors);
    expect(PathFromService).toBe(PathFromErrors);
    expect(ManifestFromService).toBe(ManifestFromErrors);

    const disabled = new DisabledFromService();
    const notFound = new NotFoundFromService('cp_x');
    const pathErr = new PathFromService('bad path');
    const manifest = new ManifestFromService();
    expect(disabled).toBeInstanceOf(AppError);
    expect(disabled).toBeInstanceOf(DisabledFromErrors);
    expect(disabled.code).toBe('CHECKPOINT_DISABLED');
    expect(notFound.code).toBe('CHECKPOINT_NOT_FOUND');
    expect(pathErr.code).toBe('CHECKPOINT_PATH_ESCAPE');
    expect(manifest.code).toBe('CHECKPOINT_MANIFEST_INVALID');
  });
});

describe('CheckpointService 拆分后真实链路', () => {
  it('enabled=false 时 capture 抛同一引用的 CheckpointDisabledError', async () => {
    const svc = makeService(false);
    const err = await svc.capture(SESSION).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err).toBeInstanceOf(DisabledFromService);
    expect(err).toBeInstanceOf(DisabledFromErrors);
    expect((err as AppError).code).toBe('CHECKPOINT_DISABLED');
  });

  it('捕获→篡改与新增文件→回滚：内容还原且快照外新文件不被误删', async () => {
    const file = path.join(workspace, 'a.txt');
    await writeFile(file, 'version-1', 'utf8');
    const svc = makeService(true);
    const summary = await svc.capture(SESSION, { files: ['a.txt'] });
    expect(summary.fileCount).toBe(1);

    await writeFile(file, 'version-2-broken', 'utf8');
    const extra = path.join(workspace, 'extra.txt');
    await writeFile(extra, 'unrelated', 'utf8');

    const report = await svc.restore(summary.id);
    expect(report.ok).toBe(true);
    expect(report.restored).toContain('a.txt');
    expect(await readFile(file, 'utf8')).toBe('version-1');
    expect(existsSync(extra)).toBe(true);
  });

  it('captureAfter 登记 create 后 restore 真实删除新建文件，报告 deleted 命中', async () => {
    const svc = makeService(true);
    const runId = 'run_created_split';
    const before = await svc.capture(SESSION, { files: ['created.txt'], runId, step: 1 });
    expect(before.created).toBe(false);

    const createdAbs = path.join(workspace, 'created.txt');
    await writeFile(createdAbs, 'created-by-run\n', 'utf8');
    const after = await svc.captureAfter(runId, 1, {
      files: ['created.txt'],
      createdFiles: ['created.txt'],
      sessionId: SESSION,
      toolCallIds: [],
    });
    expect(after).not.toBeNull();
    expect(after!.files[0]).toMatchObject({ operation: 'create', beforeSha256: null });
    expect(existsSync(createdAbs)).toBe(true);

    const report = await svc.restore(after!.checkpointId);
    expect(report.ok).toBe(true);
    expect(report.deleted).toContain('created.txt');
    expect(existsSync(createdAbs)).toBe(false);
  });

  it('manifest_json 损坏时 restore 抛同一引用的 CheckpointManifestError', async () => {
    const file = path.join(workspace, 'bad.txt');
    await writeFile(file, 'payload', 'utf8');
    const svc = makeService(true);
    const summary = await svc.capture(SESSION, { files: ['bad.txt'] });
    db.run('UPDATE workspace_checkpoints SET manifest_json = ? WHERE id = ?', ['{bad-json', summary.id]);

    const err = await svc.restore(summary.id).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ManifestFromService);
    expect(err).toBeInstanceOf(ManifestFromErrors);
    expect((err as AppError).code).toBe('CHECKPOINT_MANIFEST_INVALID');
  });

  it('路径越界抛出的异常 instanceof 原入口与新模块的 CheckpointPathError 均成立', async () => {
    const svc = makeService(true);
    const err = await svc.capture(SESSION, { files: ['../escape.txt'] }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err).toBeInstanceOf(PathFromService);
    expect(err).toBeInstanceOf(PathFromErrors);
    expect((err as AppError).code).toBe('CHECKPOINT_PATH_ESCAPE');
  });

  it('静态契约 pin 签名保留，服务主体与新建辅助模块行数达标', () => {
    const src = readFileSync(path.join(TX_DIR, 'checkpoint.service.ts'), 'utf8');
    const lines = src.split('\n').length;
    expect(src).toContain('pin(id: string, pinned: boolean)');
    expect(lines).toBeLessThanOrEqual(915);
    expect(1307 - lines).toBeGreaterThanOrEqual(300);
    for (const f of ['checkpoint-errors.ts', 'checkpoint-path-utils.ts', 'checkpoint-diff-utils.ts']) {
      expect(checkerLines(f)).toBeLessThanOrEqual(295);
    }
  });
});
