/**
 * post-sync-verify 工作台依赖版本判据测试（轮 7 · R6-NEW-1 · 修复）。
 *
 * 旧实现用 startsWith('19') / startsWith('6') / startsWith('4') 匹配依赖串；
 * 真实 workbench package.json 是 ^19.0.0 / ^6.0.5 / ^4.21.2 → 恒「待验证」（假红）。
 * R7 改为解析 semver 主版本号比对；本文件锁死正例（caret/tilde/精确版本）
 * 与负例（主版本不符 / 非法版本串 → 待验证）。
 * R8-NEW-4（增强·边界锁）：npm 别名（`npm:pkg@19`）、区间（`>=4 <5`）、通配（`*` / `19.x`）
 * 一律 fail-safe →「待验证」——不猜别名目标包、不猜区间交集，宁可不判也不假绿。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkWorkbench } from '../src/services/post-sync-verify/workbench-verifier.js';
import type { CheckerContext, VerificationRecord } from '../src/services/post-sync-verify/types.js';

let sandboxRoot: string;

function ctx(): CheckerContext {
  return { sandboxRoot, signal: new AbortController().signal };
}

function writeRel(rel: string, content: string): void {
  const full = path.join(sandboxRoot, rel);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content, 'utf-8');
}

function setupWorkbench(react: string, vite: string, express: string): void {
  writeRel(
    path.join('codelens-evolution-workbench', 'client', 'package.json'),
    JSON.stringify({ dependencies: { react }, devDependencies: { vite } }),
  );
  // checkFrontend 要求 client/src 存在（判据：目录 + 依赖版本 + src 三者齐备）
  writeRel(path.join('codelens-evolution-workbench', 'client', 'src', 'main.tsx'), '// entry\n');
  writeRel(
    path.join('codelens-evolution-workbench', 'server', 'package.json'),
    JSON.stringify({ dependencies: { express } }),
  );
  writeRel(
    path.join('codelens-evolution-workbench', 'server', 'src', 'index.ts'),
    "import 'node:sqlite';\n",
  );
}

async function rec(id: string): Promise<VerificationRecord> {
  const records = await checkWorkbench([], ctx());
  const r = records.find((x) => x.编号 === id);
  expect(r, `未找到记录 ${id}`).toBeDefined();
  return r!;
}

beforeEach(() => {
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-verify-wbver-'));
});

afterEach(() => {
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('R6-NEW-1 工作台依赖版本判据解析主版本号', () => {
  it('正例：真实工作台版本串（^19.0.0 / ^6.0.5 / ^4.21.2）→ 前端/后端验证通过', async () => {
    setupWorkbench('^19.0.0', '^6.0.5', '^4.21.2');
    expect((await rec('已完成-工作台-前端')).结论).toBe('验证通过');
    expect((await rec('已完成-工作台-后端')).结论).toBe('验证通过');
  });

  it('正例：精确版本与 tilde 版本（19.2.0 / ~6.1.0 / 4.21.2）同样命中', async () => {
    setupWorkbench('19.2.0', '~6.1.0', '4.21.2');
    expect((await rec('已完成-工作台-前端')).结论).toBe('验证通过');
    expect((await rec('已完成-工作台-后端')).结论).toBe('验证通过');
  });

  it('负例：React 主版本不符（^18.2.0）→ 前端待验证', async () => {
    setupWorkbench('^18.2.0', '^6.0.5', '^4.21.2');
    const r = await rec('已完成-工作台-前端');
    expect(r.结论).toBe('待验证');
    expect(r.备注).toContain('依赖版本OK=false');
  });

  it('负例：Vite 主版本不符（^5.4.0）→ 前端待验证', async () => {
    setupWorkbench('^19.0.0', '^5.4.0', '^4.21.2');
    expect((await rec('已完成-工作台-前端')).结论).toBe('待验证');
  });

  it('负例：Express 主版本不符（^5.0.0）→ 后端待验证', async () => {
    setupWorkbench('^19.0.0', '^6.0.5', '^5.0.0');
    expect((await rec('已完成-工作台-后端')).结论).toBe('待验证');
  });

  it('负例：非法版本串（latest / 空串 / workspace:*）→ 不猜测，待验证', async () => {
    setupWorkbench('latest', '', 'workspace:*');
    expect((await rec('已完成-工作台-前端')).结论).toBe('待验证');
    expect((await rec('已完成-工作台-后端')).结论).toBe('待验证');
  });

  it('负例（R8-NEW-4）：npm 别名（npm:react@19.0.0）不解析别名目标包 → 待验证', async () => {
    setupWorkbench('npm:react@19.0.0', '^6.0.5', '^4.21.2');
    const r = await rec('已完成-工作台-前端');
    expect(r.结论).toBe('待验证');
    expect(r.备注).toContain('依赖版本OK=false');
  });

  it('负例（R8-NEW-4）：区间写法（>=19 <20 / >=6 <7 / >=4 <5）不猜交集 → 待验证', async () => {
    setupWorkbench('>=19 <20', '>=6 <7', '>=4 <5');
    expect((await rec('已完成-工作台-前端')).结论).toBe('待验证');
    expect((await rec('已完成-工作台-后端')).结论).toBe('待验证');
  });

  it('负例（R8-NEW-4）：通配版本（* / 19.x / 4.x）→ 待验证', async () => {
    setupWorkbench('*', '19.x', '4.x');
    expect((await rec('已完成-工作台-前端')).结论).toBe('待验证');
    expect((await rec('已完成-工作台-后端')).结论).toBe('待验证');
  });
});
