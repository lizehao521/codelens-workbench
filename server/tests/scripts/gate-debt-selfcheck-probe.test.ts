/**
 * 轮 112 · R112-C1（承接 R111-C2）判据：`gate-debt.mjs --check` 自检闸的
 * **其余纯函数行为盲区**。
 *
 * 现状（轮 111 收口后实测 `server/scripts/_r112_probe.mjs`）：
 *   R111-C1 给 `buildDebtCoverage` 补了行为探针（`checkDebtCoverageSelf`）+
 *   模型注入判别力，但 lib 其余纯函数 **仍只有 typeof 检查**：`--check` 的 stdout
 *   实测「compareDebt / reconcileDebt / buildDebtHistory / 对账 / 历史」全为 false。
 *   后果：把 `reconcileDebt` 的 `unchanged` 硬写成 true（对账恒绿）、把
 *   `buildDebtHistory` 的「1 份快照无趋势」改成编造 trend、把 `snapshotFileName`
 *   的冒号/点替换删掉（Windows 非法文件名 + 字典序失效），`--check` 依旧 exit 0
 *   打印 [OK] —— 这正是 R58-C5 / R111-C1 修过的「只验存在不验行为」的残留。
 *
 * 本判据钉死（新增 = `--check` 补 4 个行为探针，不改任何既有读数 / 台账口径）：
 *   1) `--check` 在真实代码下 exit 0，且 stdout 出现 4 个新自检段标题；
 *   2) 4 个自检纯函数在真实现下返回 problems=[]；
 *   3) 判别力 / 反向探针：每个自检注入「坏实现」必须返回非空 problems
 *      （对账丢 grown / 只读对账恒 unchanged / 1 份快照编造 trend /
 *       文件名保留冒号）—— 不能被打红的自检不是闸；
 *   4) `--check` 仍只读：真台账与 manifest 逐字节不变。
 *
 * 测试目的：证明 4 个纯函数的行为被闸门自检钉住，而非只钉住「函数存在」。
 * 运行方式：npx vitest run tests/scripts/gate-debt-selfcheck-probe.test.ts（cwd=server）
 * 预期结果：全绿；删掉任一自检或 `--check` 里的接线段 → 立刻红。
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
const selfFile = path.join(repoRoot, 'scripts', 'review', 'lib', 'gate-debt-selfcheck.mjs');
const realLedger = path.join(repoRoot, 'docs', 'review', 'gate-debt.json');
const realManifest = path.join(repoRoot, 'docs', 'review', 'repro', 'manifest.json');

type SelfMod = {
  checkCompareSelf?: (impl?: unknown) => string[];
  checkReconcileSelf?: (impl?: unknown) => string[];
  checkHistorySelf?: (impl?: unknown) => string[];
  checkSnapshotNameSelf?: (impl?: unknown) => string[];
};
type LibMod = {
  compareDebt: (p: unknown, n: unknown) => { ok: boolean; counts: Record<string, number>; added: unknown[]; grown: unknown[]; shrunk: unknown[]; cleared: unknown[] };
  buildDebtHistory: (s: unknown) => { ok: boolean; history?: Record<string, unknown> };
};

const loadSelf = async (): Promise<SelfMod> => (await import(pathToFileURL(selfFile).href)) as SelfMod;
const loadLib = async (): Promise<LibMod> => (await import(pathToFileURL(libFile).href)) as LibMod;
const runCli = (args: string[]) =>
  spawnSync(process.execPath, [cliFile, ...args], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });

/** 2 条债务项：一条新增（added）+ 一条增长（grown）。 */
const debtWith = (deltaA: number, deltaB: number) => ({
  items: [
    { rule: 'R-a', severity: 'P1', file: 'a.ts', base: 0, now: deltaA, delta: deltaA },
    { rule: 'R-b', severity: 'P1', file: 'b.ts', base: 1, now: 1 + deltaB, delta: deltaB },
  ],
});

describe('R112-C1 · gate-debt --check 其余纯函数行为自检', () => {
  it('① --check exit 0，且 stdout 出现 4 个新自检段标题', () => {
    const r = runCli(['--check']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('[OK]');
    for (const mark of ['对账自检', '只读对账自检', '历史自检', '快照文件名自检']) {
      expect(r.stdout.includes(mark), `--check 输出缺「${mark}」`).toBe(true);
    }
  });

  it('② 4 个自检函数在真实现下返回 problems=[]', async () => {
    const m = await loadSelf();
    for (const name of ['checkCompareSelf', 'checkReconcileSelf', 'checkHistorySelf', 'checkSnapshotNameSelf']) {
      expect(typeof m[name], `${name} 未导出`).toBe('function');
    }
    expect(m.checkCompareSelf!()).toEqual([]);
    expect(m.checkReconcileSelf!()).toEqual([]);
    expect(m.checkHistorySelf!()).toEqual([]);
    expect(m.checkSnapshotNameSelf!()).toEqual([]);
  });

  it('③ 反向探针：compareDebt 丢 grown（债务增长当没变化）→ 打红', async () => {
    const m = await loadSelf();
    const real = await loadLib();
    const bad = (prev: unknown, next: unknown) => {
      const r = real.compareDebt(prev, next);
      if (!r.ok) return r;
      return { ...r, counts: { ...r.counts, grown: 0 }, grown: [] };
    };
    const problems = m.checkCompareSelf!(bad);
    expect(Array.isArray(problems)).toBe(true);
    expect(problems.length).toBeGreaterThan(0);
  });

  it('④ 反向探针：reconcileDebt 恒 unchanged=true → 打红', async () => {
    const m = await loadSelf();
    const bad = () => ({
      ok: true,
      unchanged: true,
      counts: { added: 0, grown: 0, shrunk: 0, cleared: 0 },
      added: [],
      grown: [],
      shrunk: [],
      cleared: [],
    });
    const problems = m.checkReconcileSelf!(bad);
    expect(problems.length).toBeGreaterThan(0);
  });

  it('⑤ 反向探针：buildDebtHistory 在 1 份快照上编造 trend → 打红', async () => {
    const m = await loadSelf();
    const real = await loadLib();
    const bad = (snaps: unknown) => {
      const r = real.buildDebtHistory(snaps);
      if (!r.ok || !r.history) return r;
      return { ...r, history: { ...r.history, trend: { deltaRegressions: 0, deltaBlocking: 0 } } };
    };
    const problems = m.checkHistorySelf!(bad);
    expect(problems.length).toBeGreaterThan(0);
  });

  it('⑥ 反向探针：snapshotFileName 保留冒号（Windows 非法）→ 打红', async () => {
    const m = await loadSelf();
    const bad = (debt: unknown) => {
      const at = String((debt as { snapshotAt?: string })?.snapshotAt || '2026-01-01T00:00:00.000Z');
      return `${at}.json`;
    };
    const problems = m.checkSnapshotNameSelf!(bad);
    expect(problems.length).toBeGreaterThan(0);
  });

  it('⑦ --check 仍只读：真台账与 manifest 逐字节不变', () => {
    const beforeLedger = readFileSync(realLedger, 'utf8');
    const beforeManifest = readFileSync(realManifest, 'utf8');
    const r = runCli(['--check']);
    expect(r.status).toBe(0);
    expect(readFileSync(realLedger, 'utf8')).toBe(beforeLedger);
    expect(readFileSync(realManifest, 'utf8')).toBe(beforeManifest);
  });

  it('⑧ 自检夹具不依赖真台账（debtWith 夹具形状合法）', () => {
    expect(debtWith(2, 1).items.length).toBe(2);
  });
});
