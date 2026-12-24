/**
 * 轮 19 · R19-C6 判据：severityThreshold 必须真的过滤（三档：必要 > 建议 > 可选）。
 *
 * 现状（改前）：工具契约写「低于阈值的变更不报告」，severityThreshold 从工具传到
 * AdaptRequest 后服务层**从不读它**（阈值空转）。
 * 目标：threshold 决定保留档位；coverage 与落库变更清单同源（过滤后再算覆盖）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { AdaptRepository } from '../src/services/fullstack-adapt/adapt.repository.js';
import { AdaptService } from '../src/services/fullstack-adapt/adapt.service.js';
import { loadAdaptConfig } from '../src/services/fullstack-adapt/config.js';
import type { AdaptChange, AdaptExecutionContext, AdaptRequest } from '../src/services/fullstack-adapt/types.js';

const config = loadAdaptConfig({});
const DIMS = { 目录结构: true, 配置一致性: true, 接口契约: true, 依赖对齐: true, 路由映射: true } as const;

let db: Db;
let sandboxRoot: string;
let repo: AdaptRepository;

function ctx(): AdaptExecutionContext {
  return { sandboxRoot, signal: new AbortController().signal, reportProgress: () => {} };
}

function request(severityThreshold?: AdaptRequest['severityThreshold']): AdaptRequest {
  return { scope: 'client', granularity: '全栈', dimensions: DIMS, adversarial: null, ...(severityThreshold ? { severityThreshold } : {}) };
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-r19c6-'));
  mkdirSync(path.join(sandboxRoot, 'client/src/components'), { recursive: true });
  mkdirSync(path.join(sandboxRoot, 'client/src/services'), { recursive: true });
  mkdirSync(path.join(sandboxRoot, 'server/src/routes'), { recursive: true });
  writeFileSync(path.join(sandboxRoot, 'client/src/components/a.tsx'), 'export const a = 1;\n', 'utf8');
  // 依赖对齐 → 建议级（react 仅前端 / express 仅后端）；配置一致性（交集为空）→ 0 变更
  writeFileSync(path.join(sandboxRoot, 'client/package.json'), JSON.stringify({ dependencies: { react: '18.0.0' } }), 'utf8');
  writeFileSync(path.join(sandboxRoot, 'server/package.json'), JSON.stringify({ dependencies: { express: '4.0.0' } }), 'utf8');
  // 接口契约 → 必要级（GET /api/missing 后端不存在）
  writeFileSync(path.join(sandboxRoot, 'client/src/services/api.ts'), "import axios from 'axios'; axios.get('/api/missing');\n", 'utf8');
  writeFileSync(path.join(sandboxRoot, 'server/src/routes/users.ts'), "router.get('/api/users', (req,res)=>{});\n", 'utf8');
  repo = new AdaptRepository(db);
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('R19-C6 · severityThreshold 三档过滤', () => {
  it("threshold='必要' → 建议级（依赖对齐）被滤掉，必要级（接口契约/目录结构）保留", async () => {
    const svc = new AdaptService(repo, config);
    const result = await svc.adapt(request('必要'), ctx());
    const cov = result.adaptPlan.dimensionCoverage;
    expect(cov['依赖对齐']).toBe('通过');
    expect(Array.isArray(cov['接口契约'])).toBe(true);
    expect(Array.isArray(cov['目录结构'])).toBe(true);
    const kinds = (cov['接口契约'] as AdaptChange[]).map((c) => c.level);
    expect(kinds.every((l) => l === '必要')).toBe(true);
  });

  it("threshold='建议' → 建议级保留（与必要级并存）", async () => {
    const svc = new AdaptService(repo, config);
    const result = await svc.adapt(request('建议'), ctx());
    const cov = result.adaptPlan.dimensionCoverage;
    expect(Array.isArray(cov['依赖对齐'])).toBe(true);
    expect(Array.isArray(cov['接口契约'])).toBe(true);
  });

  it("threshold='可选'（最低档）与缺省（不过滤）等价 → 建议级同样保留", async () => {
    const svc = new AdaptService(repo, config);
    const low = await svc.adapt(request('可选'), ctx());
    const none = await svc.adapt(request(undefined), ctx());
    expect(Array.isArray(low.adaptPlan.dimensionCoverage['依赖对齐'])).toBe(true);
    expect(Array.isArray(none.adaptPlan.dimensionCoverage['依赖对齐'])).toBe(true);
    expect(JSON.stringify(low.adaptPlan.dimensionCoverage)).toBe(JSON.stringify(none.adaptPlan.dimensionCoverage));
  });
});
