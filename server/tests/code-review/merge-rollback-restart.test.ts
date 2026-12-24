/**
 * 轮 28 · R28-C1（E-05）判据：MergeService rollback 跨重启仍可用（checkpoints 不再只活内存）。
 *
 * 诊断（方向一 · 空转 / 方向二 · 裸奔）：
 *   MergeService.checkpoints 是内存 Map<resultId, checkpointId>。merge 时确实调了
 *   checkpointService.capture(`merge-${resultId}`) —— 快照已落库（workspace_checkpoints
 *   的 session_id = `merge-<resultId>`），但进程重启后内存映射为空 → rollback 一律
 *   404「无回滚快照」：持久化快照白拍，证据链只有内存。
 *
 * 判据：
 *  1) 同一 db / checkpointService 新建第二个 MergeService（模拟重启：内存映射为空）后，
 *     rollback 仍按 capture 时写入的 session_id 找回快照并恢复合并前内容；
 *  2) 无快照的 resultId 仍 NOT_FOUND 404（回退查找不得放松 fail-closed）。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/code-review/merge-rollback-restart.test.ts
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../../src/repositories/db.js';
import { SCHEMA_SQL } from '../../src/repositories/schema.js';
import { ReportRepository } from '../../src/services/code-review/report.repository.js';
import { MergeService } from '../../src/services/code-review/merge.service.js';
import { loadReviewConfig } from '../../src/services/code-review/config.js';
import { CheckpointService } from '../../src/services/tx/checkpoint.service.js';
import type { AnnotationResult, MergeExecutionContext } from '../../src/services/code-review/types.js';

let db: Db;
let sandboxRoot: string;
let blobRoot: string;
let repo: ReportRepository;
let checkpointService: CheckpointService;

const config = loadReviewConfig({});

function ctx(): MergeExecutionContext {
  return { sandboxRoot, signal: new AbortController().signal, reportProgress: () => {} };
}

function makeResult(originalPath: string, annotated: string, confirmedBy: string): AnnotationResult {
  return {
    resultId: 'r-' + Math.random().toString(36).slice(2),
    originalPath,
    annotatedContent: annotated,
    diff: '',
    annotationCount: 1,
    status: '待确认',
    confirmedBy,
    uninferrableLines: [],
  };
}

beforeEach(async () => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  const base = mkdtempSync(path.join(tmpdir(), 'codelens-merge-restart-'));
  sandboxRoot = path.join(base, 'workspace');
  blobRoot = path.join(base, 'blobs');
  await mkdir(sandboxRoot, { recursive: true });
  await mkdir(blobRoot, { recursive: true });
  repo = new ReportRepository(db);
  checkpointService = new CheckpointService({ db, sandboxRoot, enabled: true, maxFiles: 0, maxBytes: 0, blobRoot });
});

afterEach(() => {
  db.close();
  try {
    rmSync(path.dirname(sandboxRoot), { recursive: true, force: true });
  } catch {
    /* noop */
  }
});

describe('R28-C1 · MergeService rollback 跨重启（E-05）', () => {
  it('重启后 rollback：新 MergeService（空内存映射）仍能找回已落库快照并恢复合并前内容', async () => {
    const original = 'export const x = 1;\n';
    const annotated = '// 导出 x\nexport const x = 1;\n';
    const abs = path.join(sandboxRoot, 'test.ts');
    writeFileSync(abs, original, 'utf8');
    const result = makeResult('test.ts', annotated, new Date().toISOString());
    await repo.saveAnnotationResult(result);

    const before = new MergeService(repo, config, checkpointService);
    const merged = await before.merge(result.resultId, ctx());
    expect(merged.status).toBe('已合并');
    expect(await readFile(abs, 'utf8')).toBe(annotated);

    // 模拟进程重启：新实例 = 空内存 Map；db 与快照正文仍在盘上
    const after = new MergeService(repo, config, checkpointService);
    const rolled = await after.rollback(result.resultId, ctx());
    expect(rolled.status).toBe('已回滚');
    expect(await readFile(abs, 'utf8')).toBe(original);
  });

  it('无快照结果：rollback 仍 NOT_FOUND 404（不因回退查找放松 fail-closed）', async () => {
    const result = makeResult('ghost.ts', 'x\n', new Date().toISOString());
    result.status = '已合并';
    await repo.saveAnnotationResult(result);
    const svc = new MergeService(repo, config, checkpointService);
    await expect(svc.rollback(result.resultId, ctx())).rejects.toThrow('NOT_FOUND');
  });
});
