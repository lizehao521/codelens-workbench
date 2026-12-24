/**
 * DEBATE-C2 · repositories 类方法级零引用纳入 `scan-capabilities` 常设口径（轮 42）
 *
 * 诊断（轮 41 剩余风险辩论 R41-A2）：
 *   `scan-capabilities.mjs::scanDeadExports` 的 `exportRe` 是**导出级**口径 —— `class` 只数
 *   类声明本身，**类方法（`class X { foo() {} }`）不在扫描面**。轮 40 用一次性脚本才补出
 *   4 个零引用仓储方法（`checkpoint.listOldRuns/listPruned` + `plan.getActiveBySession/setRunId`）
 *   → 「死方法堆积」没有可复跑的常设闸。
 *
 * 本判据只读 `--json` 的 `classMethodWiring` 字段（不改 protected 的 `scan-capabilities.test.ts`，
 * 不改 `deadExports.dead` 的 exact 3 protected 断言）：
 *   ① 读数非空（scope=server/src/repositories；scannedFiles / scannedMethods > 0）；
 *   ② zeroRef = []（轮 41 复跑 0 债，轮 40 已清）；
 *   ③ 合成夹具自证（注释自指不算引用，防假活）——由 `--selfcheck` 新增项断言。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const scanner = path.join(repoRoot, 'scripts', 'review', 'scan-capabilities.mjs');

const runScanner = (args: string[]) =>
  spawnSync(process.execPath, [scanner, ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 60_000,
  });

type ClassMethodWiring = {
  scope: string;
  scannedFiles: number;
  scannedMethods: number;
  zeroRef: string[];
};

const loadWiring = (): ClassMethodWiring => {
  const r = runScanner(['--json']);
  expect(r.status, `stderr: ${r.stderr}`).toBe(0);
  const data = JSON.parse(r.stdout) as { classMethodWiring?: ClassMethodWiring };
  expect(data.classMethodWiring, '--json 必须含 classMethodWiring 常设读数').toBeTruthy();
  return data.classMethodWiring!;
};

describe('DEBATE-C2 · repositories 类方法级零引用常设口径', () => {
  it('① --json 含 classMethodWiring 读数（scope=server/src/repositories；文件/方法非空）', () => {
    const w = loadWiring();
    expect(w.scope).toBe('server/src/repositories');
    expect(w.scannedFiles).toBeGreaterThan(0);
    expect(w.scannedMethods).toBeGreaterThan(0);
    expect(Array.isArray(w.zeroRef)).toBe(true);
  });

  it('② 当前零引用仓储类方法 = []（轮 41 复跑 0 债，轮 40 已清）', () => {
    const w = loadWiring();
    expect(w.zeroRef).toEqual([]);
  });

  it('③ 合成夹具自证：注释自指不算引用（防假活）—— --selfcheck 含该类方法口径项', () => {
    const r = runScanner(['--selfcheck']);
    expect(r.status, `stderr: ${r.stderr}\nstdout: ${r.stdout}`).toBe(0);
    expect(r.stdout).toContain('类方法级零引用口径自证');
    expect(r.stdout).toContain('[PASS] 能力扫描器自证');
  });
});
