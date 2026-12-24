/**
 * fullstack-adapt 适配合并 · JSON 目标写前护栏（轮 20 · R20-C2 / C-03）。
 *
 * 背景（R19-Q7）：merge 把 AdaptChange.description（中文建议句）当文件内容写入 filePath；
 * 配置一致性维度产出的 filePath 恰是真实工程文件 package.json / tsconfig.json（见
 * dimension-checkers/config-consistency.checker.ts 的 suggest('package.json', …)）→
 * 合并会用建议句覆盖它们。既有 protected 用例（tests/fullstack-adapt/merge-atomicity）
 * 把「description 即内容」钉死在 .tsx 目标上（契约红线，不改）。
 *
 * 本护栏只做一件不破坏 protected 行为的事：**已存在**的 .json 目标，写入内容必须能
 * JSON.parse（且是对象/数组）—— 不是合法 JSON 即视同校验失败 → 快照恢复 → 已回滚（不落盘）。
 * 判据：① 非法 JSON 覆盖已存在的 package.json 拒写（红）；② 合法 JSON 照写（按内容判定）；
 * ③ 非 .json 目标不受影响（不误伤 protected 钉住的行为）；
 * ④ 尚未存在的 .json 目标不拦（protected e2e 钉住 adapt(client) 会新建 client/package.json
 *    并合并成功 —— 收窄是刻意的，剩余风险见 docs/review/round20-c-legacy.md）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { AdaptRepository } from '../src/services/fullstack-adapt/adapt.repository.js';
import { AdaptMergeService } from '../src/services/fullstack-adapt/adapt-merge.service.js';
import { loadAdaptConfig } from '../src/services/fullstack-adapt/config.js';
import { CheckpointService } from '../src/services/tx/checkpoint.service.js';
import type { AdaptPlan, AdaptChange, MergeExecutionContext } from '../src/services/fullstack-adapt/types.js';

let db: Db;
let sandboxRoot: string;
let blobRoot: string;
let repo: AdaptRepository;
const config = loadAdaptConfig({});
let checkpointService: CheckpointService;

const ORIGINAL_PKG = '{"name":"orig","dependencies":{}}';

function ctx(): MergeExecutionContext {
  return { sandboxRoot, signal: new AbortController().signal, reportProgress: () => {} };
}

/** 构造含变更条目的适配方案（collectWriteEntries 从中展平写入条目）。 */
function makePlan(planId: string, scope: string, changes: AdaptChange[]): AdaptPlan {
  return {
    planId,
    scope,
    granularity: '前端层',
    adaptedAt: new Date().toISOString(),
    dimensionCoverage: {
      目录结构: changes.length > 0 ? changes : '通过',
      配置一致性: '通过',
      接口契约: '通过',
      依赖对齐: '通过',
      路由映射: '通过',
    },
    status: '待确认',
  };
}

function change(filePath: string, description: string): AdaptChange {
  return { filePath, line: 1, dimension: '目录结构', level: '必要', description, changeType: '修改' };
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  const base = mkdtempSync(path.join(tmpdir(), 'codelens-merge-json-guard-'));
  sandboxRoot = path.join(base, 'workspace');
  blobRoot = path.join(base, 'blobs');
  mkdirSync(path.join(sandboxRoot, 'client/src'), { recursive: true });
  mkdirSync(blobRoot, { recursive: true });
  writeFileSync(path.join(sandboxRoot, 'client/package.json'), ORIGINAL_PKG, 'utf8');
  writeFileSync(path.join(sandboxRoot, 'client/src/x.tsx'), 'original', 'utf8');
  repo = new AdaptRepository(db);
  checkpointService = new CheckpointService({ db, sandboxRoot, enabled: true, maxFiles: 0, maxBytes: 0, blobRoot });
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('AdaptMergeService · JSON 目标写前护栏', () => {
  it('中文建议句（非 JSON）写入 package.json → 拒写并回滚，原文件保持不变', async () => {
    const plan = makePlan('j-1', 'client/package.json', [
      change('client/package.json', '共同依赖 react 版本不一致：前端 18.0.0 / 后端 17.0.0'),
    ]);
    await repo.saveAdaptPlan(plan);
    const svc = new AdaptMergeService(repo, config, checkpointService);
    const merged = await svc.merge({ adaptPlanId: plan.planId, confirm: true }, ctx());
    expect(merged.mergeStatus).toBe('已回滚');
    const after = await readFile(path.join(sandboxRoot, 'client/package.json'), 'utf8');
    expect(after).toBe(ORIGINAL_PKG);
    expect((await repo.getAdaptPlan(plan.planId))?.status).toBe('已回滚');
  });

  it('合法 JSON 内容写入 package.json → 照常合并（按内容判定，不做 .json 路径一刀切）', async () => {
    const next = '{"name":"next","dependencies":{"react":"18.0.0"}}';
    const plan = makePlan('j-2', 'client/package.json', [change('client/package.json', next)]);
    await repo.saveAdaptPlan(plan);
    const svc = new AdaptMergeService(repo, config, checkpointService);
    const merged = await svc.merge({ adaptPlanId: plan.planId, confirm: true }, ctx());
    expect(merged.mergeStatus).toBe('已合并');
    const after = await readFile(path.join(sandboxRoot, 'client/package.json'), 'utf8');
    expect(after).toBe(next);
  });

  it('非 .json 目标不受护栏影响（protected 钉住的 description 即内容行为不变）', async () => {
    const plan = makePlan('j-3', 'client/src/x.tsx', [
      change('client/src/x.tsx', '适配变更内容'),
    ]);
    await repo.saveAdaptPlan(plan);
    const svc = new AdaptMergeService(repo, config, checkpointService);
    const merged = await svc.merge({ adaptPlanId: plan.planId, confirm: true }, ctx());
    expect(merged.mergeStatus).toBe('已合并');
    const after = await readFile(path.join(sandboxRoot, 'client/src/x.tsx'), 'utf8');
    expect(after).toBe('适配变更内容');
  });

  it('尚未存在的 .json 目标不拦（protected e2e 钉住 adapt(client) 会新建 client/package.json）', async () => {
    const plan = makePlan('j-4', 'client/src', [
      change('client/tsconfig.json', '前端 package.json 缺失，无法比对依赖对齐'),
    ]);
    await repo.saveAdaptPlan(plan);
    const svc = new AdaptMergeService(repo, config, checkpointService);
    const merged = await svc.merge({ adaptPlanId: plan.planId, confirm: true }, ctx());
    expect(merged.mergeStatus).toBe('已合并');
    const created = await readFile(path.join(sandboxRoot, 'client/tsconfig.json'), 'utf8');
    expect(created).toBe('前端 package.json 缺失，无法比对依赖对齐');
  });
});
