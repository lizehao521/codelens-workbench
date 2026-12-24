/**
 * 轮 19 · R19-C1 判据：fullstack-adapt 维度检查器抛错必须留痕，不得假绿。
 *
 * 现状（改前）：AdaptService.adapt 的 `catch {}` 把检查器异常吞掉 → 该维度在
 * dimensionCoverage 里落成「通过」（= 用「没测」换绿灯）；AdaptPlan 无 errors。
 * 目标：异常维度落 [检查失败] 占位变更（非「通过」），errors 里留原始异常。
 *
 * 同时锁住共享 computeCoverage 的三态口径（已禁用 / 检查失败 / 通过）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';

// 让目录结构检查器抛错（模拟检查器自身异常）。
vi.mock('../src/services/fullstack-adapt/dimension-checkers/directory-structure.checker.js', () => ({
  checkDirectoryStructure: () => {
    throw new Error('boom-checker');
  },
}));

import { AdaptRepository } from '../src/services/fullstack-adapt/adapt.repository.js';
import { AdaptService } from '../src/services/fullstack-adapt/adapt.service.js';
import { loadAdaptConfig } from '../src/services/fullstack-adapt/config.js';
import type { AdaptChange, AdaptExecutionContext, AdaptRequest } from '../src/services/fullstack-adapt/types.js';

const config = loadAdaptConfig({});
const DIMS = { 目录结构: true, 配置一致性: true, 接口契约: true, 依赖对齐: true, 路由映射: true } as const;

let db: Db;
let sandboxRoot: string;

function ctx(): AdaptExecutionContext {
  return { sandboxRoot, signal: new AbortController().signal, reportProgress: () => {} };
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-r19c1-'));
  mkdirSync(path.join(sandboxRoot, 'client/src/components'), { recursive: true });
  writeFileSync(path.join(sandboxRoot, 'client/src/components/a.tsx'), 'export const a = 1;', 'utf8');
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('R19-C1 · 检查器抛错 → 维度不得标「通过」', () => {
  it('抛错的维度落 [检查失败] 占位变更 + errors 留痕', async () => {
    const repo = new AdaptRepository(db);
    const svc = new AdaptService(repo, config);
    const request: AdaptRequest = { scope: 'client', granularity: '前端层', dimensions: DIMS, adversarial: null };
    const result = await svc.adapt(request, ctx());
    const cov = result.adaptPlan.dimensionCoverage['目录结构'];
    expect(cov).not.toBe('通过');
    expect(Array.isArray(cov)).toBe(true);
    const placeholder = (cov as AdaptChange[])[0]!;
    expect(placeholder.description).toContain('[检查失败]');
    expect(placeholder.dimension).toBe('目录结构');
    expect(result.adaptPlan.errors?.some((e) => e.includes('boom-checker'))).toBe(true);
  });

  it('未抛错的维度仍按变更清单/通过 出结论（不被失败维度连坐）', async () => {
    const repo = new AdaptRepository(db);
    const svc = new AdaptService(repo, config);
    const request: AdaptRequest = { scope: 'client', granularity: '前端层', dimensions: DIMS, adversarial: null };
    const result = await svc.adapt(request, ctx());
    // 接口契约：无 api 文件 → 无变更 → 通过
    expect(result.adaptPlan.dimensionCoverage['接口契约']).toBe('通过');
    // 禁用维度：已禁用
    const disabled = await svc.adapt(
      { ...request, dimensions: { ...DIMS, 接口契约: false } },
      ctx(),
    );
    expect(disabled.adaptPlan.dimensionCoverage['接口契约']).toBe('已禁用');
  });
});

describe('R19-C1 · computeCoverage 共享口径', () => {
  it('failedDimensions 维度落占位变更；其余维度按 changes 归类', async () => {
    const { computeCoverage } = await import('../src/services/fullstack-adapt/coverage-calculator.js');
    const change: AdaptChange = {
      filePath: 'x.ts', line: 1, dimension: '依赖对齐', level: '建议', description: 'd', changeType: '新增',
    };
    const cov = computeCoverage([change], { ...DIMS }, { 路由映射: 'boom' });
    const failed = cov['路由映射'] as AdaptChange[];
    expect(Array.isArray(failed)).toBe(true);
    expect(failed[0]!.description).toContain('[检查失败]');
    expect(failed[0]!.level).toBe('必要');
    expect((cov['依赖对齐'] as AdaptChange[]).length).toBe(1);
    expect(cov['目录结构']).toBe('通过');
  });
});
