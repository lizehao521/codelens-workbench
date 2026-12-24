/**
 * post-sync-verify 端点判据测试（轮 6 · R6-C12 · 裸奔#5）。
 *
 * 旧实现：任何 '/' 开头的路径都算数、`>= 10` 即「验证通过」——10 个非 ops 路径
 * 也能凑够阈值。R6-C12：路径须为 /api/ops/*（兼容挂在 /api/ops 下的裸路径），
 * 并与期望端点集合逐一比对（不是计数阈值）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkWorkbench } from '../src/services/post-sync-verify/workbench-verifier.js';
import type { CheckerContext } from '../src/services/post-sync-verify/types.js';

/** 与 codelens-evolution-workbench/server/src/ops-router.ts 的 10 个真实注册一致。 */
const EXPECTED_BARE = [
  '/agent-runs', '/pipeline-events', '/candidates', '/health',
  '/parse-verdict', '/import-verdict', '/build-taskbook', '/dispatch-preview',
  '/candidates/:id/status', '/reseed',
];

let sandboxRoot: string;
let routerFile: string;

function ctx(): CheckerContext {
  return { sandboxRoot, signal: new AbortController().signal };
}

function writeRouter(paths: string[]): void {
  const body = paths.map((p) => `opsRouter.get('${p}', (_req, res) => { res.json({}); });`).join('\n');
  writeFileSync(routerFile, body, 'utf-8');
}

async function endpointsRecord() {
  const records = await checkWorkbench([], ctx());
  const r = records.find((x) => x.编号 === '已完成-工作台-端点');
  expect(r, '未找到端点记录').toBeDefined();
  return r!;
}

beforeEach(() => {
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-verify-endpoints-'));
  const dir = path.join(sandboxRoot, 'codelens-evolution-workbench', 'server', 'src');
  mkdirSync(dir, { recursive: true });
  routerFile = path.join(dir, 'ops-router.ts');
});

afterEach(() => {
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('R6-C12 端点判据：/api/ops 前缀兼容 + 期望集合比对', () => {
  it('裸路径 10 个期望端点全命中 → 验证通过', async () => {
    writeRouter(EXPECTED_BARE);
    const r = await endpointsRecord();
    expect(r.结论).toBe('验证通过');
  });

  it('带 /api/ops 挂载前缀的 10 个端点 → 验证通过（前缀兼容）', async () => {
    writeRouter(EXPECTED_BARE.map((p) => `/api/ops${p}`));
    const r = await endpointsRecord();
    expect(r.结论).toBe('验证通过');
  });

  it('负例：10 个非 ops 路径凑数 → 必须待验证', async () => {
    writeRouter(['/foo1', '/foo2', '/foo3', '/foo4', '/foo5', '/foo6', '/foo7', '/foo8', '/foo9', '/foo10']);
    const r = await endpointsRecord();
    expect(r.结论).toBe('待验证');
  });

  it('负例：凑满 10 个但只命中 1 个期望端点 → 必须待验证（不是计数阈值）', async () => {
    writeRouter(['/health', '/foo1', '/foo2', '/foo3', '/foo4', '/foo5', '/foo6', '/foo7', '/foo8', '/foo9']);
    const r = await endpointsRecord();
    expect(r.结论).toBe('待验证');
    expect(r.备注).toContain('1/10');
  });
});
