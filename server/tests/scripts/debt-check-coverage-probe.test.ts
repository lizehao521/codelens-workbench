/**
 * 轮 111 · R111-C1（诊断新立 · 承接轮 110 全量覆盖度读数）判据：
 * `gate-debt.mjs --check` 自检闸的 **coverage 口径自证盲区**。
 *
 * 差距（轮 110 收口后本伦实测 `_r111_probe.mjs`）：
 *   `scripts/review/lib/gate-debt.mjs` 为全量口径新增了 `allRatio` 等 8 个字段，但
 *   `gate-debt.mjs --check`（闸门自检闸）只验 schema 常量名 / 5 个函数导出 / 只读护栏，
 *   **对 buildDebtCoverage 的行为零探针**——输出里连 `ratio` / `allRatio` 都不出现
 *   （实测 `checkMentions = { allRatio: false, coverageProbe: false, ratio: false }`）。
 *   如果有人把 `allRatio` 算错（例如分母误用 blocking 或在 blocking=0 时硬写 1），
 *   `--check` 仍然 exit 0 打印 [OK]（R58-C5 刚修掉「只打印一句 [OK] 就 return 的恒真自检」，
 *   但覆盖面仍漏了覆盖度口径这一核心纯函数行为）。
 *
 * 本判据钉死（新增能力 = 自检覆盖度行为探针，不改 gate 判定口径、不改任何既有读数）：
 *   1) `--check` 在真实代码下 exit 0，且输出明确包含覆盖度自检段（`allRatio` / `全量口径自检`）；
 *   2) `--check` 自检内部用 `buildDebtCoverage` 跑合成夹具（零 blocking + 非阻断裸奔），
 *      并校验：blocking-only `ratio` 仍 1（回归锁）且全量 `allRatio` = 0（裸奔不被掩盖）；
 *   3) 判别力 / 反向探针：导出的 `checkDebtCoverageSelf`（由 gate-debt.mjs 导入用于 --check，
 *      不得触发死导出巡检 —— 判据只读源码文本或从入口模块动态核验，见下方实现方式）
 *      在注入「错误口径实现」时必须返回非空 problems（能被打红，非永真自检）；
 *   4) 自检只读：--check 前后 docs/review/gate-debt.json 与 manifest.json 逐字节不变。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const cliFile = path.join(repoRoot, 'scripts', 'review', 'gate-debt.mjs');
const libFile = path.join(repoRoot, 'scripts', 'review', 'lib', 'gate-debt.mjs');
const realLedger = path.join(repoRoot, 'docs', 'review', 'gate-debt.json');
const realManifest = path.join(repoRoot, 'docs', 'review', 'repro', 'manifest.json');

const runCli = (args: string[]) =>
  spawnSync(process.execPath, [cliFile, ...args], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });

describe('R111-C1 · gate-debt --check 覆盖度口径自证', () => {
  it('① --check exit 0，且覆盖 buildDebtCoverage 全量口径（allRatio）自检', () => {
    const r = runCli(['--check']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('[OK]');
    expect(r.stdout).toContain('allRatio');
    expect(r.stdout).toContain('全量口径自检');
  });

  it('② lib 导出 checkDebtCoverageSelf：正确实现返回 problems=[]，坏实现（allRatio 硬编码 1）被打红', async () => {
    const mod = (await import(pathToFileURL(libFile).href)) as {
      checkDebtCoverageSelf?: (impl?: unknown) => string[];
    };
    expect(typeof mod.checkDebtCoverageSelf).toBe('function');
    const good = mod.checkDebtCoverageSelf!();
    expect(good).toEqual([]);

    // 反向探针：注入「把全量口径退化成 blocking 口径（ratio=1 掩盖裸奔）」的伪实现
    const broken = (debt: { items: unknown[] }, manifest: unknown, opts?: unknown) => {
      const fn = (mod as unknown as { buildDebtCoverage: (d: unknown, m: unknown, o?: unknown) => { ok: boolean; coverage: Record<string, unknown> } }).buildDebtCoverage;
      const r = fn(debt, manifest, opts);
      return {
        ...r,
        coverage: {
          ...r.coverage,
          totals: { ...(r.coverage.totals as Record<string, unknown>), allRatio: 1 },
        },
      };
    };
    const badProblems = mod.checkDebtCoverageSelf!(broken);
    expect(Array.isArray(badProblems)).toBe(true);
    expect(badProblems.length).toBeGreaterThan(0);
  });

  it('③ --check 自检只读：真台账与 manifest 逐字节不变', () => {
    const beforeLedger = readFileSync(realLedger, 'utf8');
    const beforeManifest = readFileSync(realManifest, 'utf8');
    const r = runCli(['--check']);
    expect(r.status).toBe(0);
    expect(readFileSync(realLedger, 'utf8')).toBe(beforeLedger);
    expect(readFileSync(realManifest, 'utf8')).toBe(beforeManifest);
  });
});
