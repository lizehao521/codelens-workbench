/**
 * 轮 58 · R58-C2 判据：gate 债务历史快照 + 纵向趋势（`gate-debt.mjs --snapshot / --history` · 差距 19）。
 *
 * 差距（DeepSource 代码健康仪表盘 · 纵向趋势 / R57 剩余风险 ①）：`docs/review/gate-debt.json`
 * 是**单份覆盖** —— 每次 `--report --out` 覆写；`--reconcile` 只能比「当前台账 vs 本轮」。
 * 多轮读数（R55-58 全是 91 回归 / 16 阻断）只活在轮次 doc 的文本里，没有纵向序列。
 *
 * 本轮判据钉死：
 *   1) snapshotFileName：snapshotAt → 文件名（冒号/点换 `-`，Windows 安全，字典序可排）；
 *   2) buildDebtHistory 纯函数：按 snapshotAt 排序 + 逐快照差 + 首末趋势（1 份 → trend null）；
 *      坏输入 ok=false（不假装 0 趋势）；
 *   3) CLI `--snapshot`：**append-only** —— 同 snapshotAt（同 report.generatedAt）二跑 → exit 2
 *      拒绝覆写；换 report → 第 2 份；不改台账 / 不改基线；
 *   4) CLI `--history`：**只读**（逐字节不变 / 不新增文件）；`--json` 机读同口径；
 *   5) 护栏：`--history-dir` 指 `scripts/review` → exit 2；历史目录不存在 → exit 2；坏 JSON → exit 2；
 *   6) 接线：根 package.json 的 review:debt:snapshot / review:debt:history；真历史目录可读。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const libFile = path.join(repoRoot, 'scripts', 'review', 'lib', 'gate-debt.mjs');
const cliFile = path.join(repoRoot, 'scripts', 'review', 'gate-debt.mjs');
const realHistoryDir = path.join(repoRoot, 'docs', 'review', 'gate-debt-history');

type Reg = { rule: string; severity: string; file: string; base: number; now: number; delta: number };
type Debt = { schema: string; snapshotAt: string; totals: { regressions: number; blocking: number }; items: unknown[] };
type Series = {
  snapshotAt: string;
  regressions: number;
  blocking: number;
  deltaRegressions: number | null;
  deltaBlocking: number | null;
};
type History = {
  schema: string;
  count: number;
  series: Series[];
  trend: { deltaRegressions: number; deltaBlocking: number } | null;
};
type Mod = {
  HISTORY_SCHEMA: string;
  snapshotFileName: (d: unknown) => string;
  buildDebtHistory: (s: unknown) => { ok: boolean; history?: History; reason?: string };
};

const load = async (): Promise<Mod> => (await import(pathToFileURL(libFile).href)) as Mod;
const tmp = (): string => mkdtempSync(path.join(tmpdir(), 'codelens-history-'));
const runCli = (args: string[]) =>
  spawnSync(process.execPath, [cliFile, ...args], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });

const report = (regs: Reg[], at: string): unknown => ({
  schema: 'codelens-cross-review/v1',
  generatedAt: at,
  commit: 'abc1234',
  branch: 'main',
  gate: { passed: false, failOn: ['P0', 'P1'], blockingCount: 0, regressions: regs },
});
const reg = (rule: string, sev: string, file: string, base: number, now: number): Reg => ({
  rule,
  severity: sev,
  file,
  base,
  now,
  delta: now - base,
});

describe('R58-C2 · 历史快照纯函数（snapshotFileName / buildDebtHistory）', () => {
  it('snapshotFileName：snapshotAt → 文件名（冒号/点换 -，Windows 安全，字典序可排）', async () => {
    const mod = await load();
    expect(typeof mod.HISTORY_SCHEMA).toBe('string');
    expect(mod.snapshotFileName({ snapshotAt: '2026-12-24T10:20:51.797Z' })).toBe('2026-12-24T10-20-51-797Z.json');
    expect(mod.snapshotFileName({ snapshotAt: '2026-12-24T10:20:51.797Z' })).not.toContain(':');
    expect(mod.snapshotFileName({})).toMatch(/\.json$/);
    expect(mod.snapshotFileName(null)).toMatch(/\.json$/);
  });

  it('buildDebtHistory：按 snapshotAt 排序 + 逐快照差 + 首末趋势', async () => {
    const { buildDebtHistory } = await load();
    const a = { snapshotAt: '2026-12-24T10:00:00.000Z', commit: 'aaa', totals: { regressions: 91, blocking: 16 }, items: [] };
    const b = { snapshotAt: '2026-12-24T11:00:00.000Z', commit: 'bbb', totals: { regressions: 95, blocking: 18 }, items: [] };
    const r = buildDebtHistory([b, a]);
    expect(r.ok).toBe(true);
    const h = r.history as History;
    expect(h.schema).toBe('codelens-gate-debt-history/v1');
    expect(h.count).toBe(2);
    expect(h.series.map((s) => s.snapshotAt)).toEqual([a.snapshotAt, b.snapshotAt]);
    expect(h.series[0]?.deltaRegressions).toBeNull();
    expect(h.series[1]?.deltaRegressions).toBe(4);
    expect(h.series[1]?.deltaBlocking).toBe(2);
    expect(h.trend).toEqual({ deltaRegressions: 4, deltaBlocking: 2 });
  });

  it('单份 → trend null；空数组 → count 0；坏输入 → ok=false（不假装 0 趋势）', async () => {
    const { buildDebtHistory } = await load();
    const one = buildDebtHistory([{ snapshotAt: '2026-12-24T10:00:00.000Z', totals: { regressions: 1, blocking: 0 }, items: [] }]);
    expect(one.ok).toBe(true);
    expect(one.history?.trend).toBeNull();
    expect(one.history?.count).toBe(1);
    const empty = buildDebtHistory([]);
    expect(empty.ok).toBe(true);
    expect(empty.history?.count).toBe(0);
    expect(buildDebtHistory(null).ok).toBe(false);
    expect(buildDebtHistory([{ snapshotAt: 'x' }]).ok).toBe(false);
    expect(buildDebtHistory([{ totals: { regressions: 0, blocking: 0 }, items: 'nope' }]).ok).toBe(false);
  });
});

describe('R58-C2 · CLI --snapshot / --history（append-only + 只读）', () => {
  it('--snapshot 写进历史目录；同 report 二跑 → exit 2 不覆写；换 report → 第 2 份', async () => {
    const dir = tmp();
    const hd = path.join(dir, 'history');
    const rp = path.join(dir, 'report.json');
    writeFileSync(rp, JSON.stringify(report([reg('L2Q-empty-catch', 'P1', 'a.ts', 0, 3)], '2026-12-24T10:00:00.000Z')));
    const first = runCli(['--snapshot', '--report', rp, '--history-dir', hd]);
    expect(first.status, first.stderr).toBe(0);
    expect(readdirSync(hd)).toEqual(['2026-12-24T10-00-00-000Z.json']);
    const file = path.join(hd, '2026-12-24T10-00-00-000Z.json');
    const snap = JSON.parse(readFileSync(file, 'utf8')) as Debt;
    expect(snap.schema).toBe('codelens-gate-debt/v1');
    expect(snap.snapshotAt).toBe('2026-12-24T10:00:00.000Z');
    expect(snap.totals.regressions).toBe(1);
    const before = readFileSync(file, 'utf8');
    const again = runCli(['--snapshot', '--report', rp, '--history-dir', hd]);
    expect(again.status).toBe(2);
    expect(readFileSync(file, 'utf8')).toBe(before);
    writeFileSync(
      rp,
      JSON.stringify(report([reg('L2Q-empty-catch', 'P1', 'a.ts', 0, 5), reg('Q2L-long-line', 'P3', 'b.ts', 0, 1)], '2026-12-24T11:00:00.000Z')),
    );
    const second = runCli(['--snapshot', '--report', rp, '--history-dir', hd]);
    expect(second.status, second.stderr).toBe(0);
    expect(readdirSync(hd).length).toBe(2);
  });

  it('--history 只读：不写盘（逐字节不变 / 不新增文件）；--json 机读（count / series / trend）', async () => {
    const dir = tmp();
    const hd = path.join(dir, 'history');
    const rp = path.join(dir, 'report.json');
    writeFileSync(rp, JSON.stringify(report([reg('L2Q-empty-catch', 'P1', 'a.ts', 0, 3)], '2026-12-24T10:00:00.000Z')));
    expect(runCli(['--snapshot', '--report', rp, '--history-dir', hd]).status).toBe(0);
    writeFileSync(rp, JSON.stringify(report([reg('L2Q-empty-catch', 'P1', 'a.ts', 0, 3), reg('X2L-cross-hotspot', 'P1', 'c.ts', 0, 1)], '2026-12-24T11:00:00.000Z')));
    expect(runCli(['--snapshot', '--report', rp, '--history-dir', hd]).status).toBe(0);
    const filesBefore = readdirSync(hd).sort();
    const bytesBefore = filesBefore.map((f) => readFileSync(path.join(hd, f), 'utf8'));
    const r = runCli(['--history', '--history-dir', hd, '--json']);
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout) as History & { historyDir: string };
    expect(out.schema).toBe('codelens-gate-debt-history/v1');
    expect(out.count).toBe(2);
    expect(out.series[1]?.deltaRegressions).toBe(1);
    expect(out.trend).toEqual({ deltaRegressions: 1, deltaBlocking: 1 });
    expect(readdirSync(hd).sort()).toEqual(filesBefore);
    expect(filesBefore.map((f) => readFileSync(path.join(hd, f), 'utf8'))).toEqual(bytesBefore);
  });

  it('护栏：--history-dir 指 scripts/review → exit 2；目录不存在 → exit 2；坏 JSON → exit 2', async () => {
    const dir = tmp();
    const rp = path.join(dir, 'report.json');
    writeFileSync(rp, JSON.stringify(report([reg('L2Q-empty-catch', 'P1', 'a.ts', 0, 3)], '2026-12-24T10:00:00.000Z')));
    const onBaselineDir = runCli(['--snapshot', '--report', rp, '--history-dir', 'scripts/review']);
    expect(onBaselineDir.status).toBe(2);
    expect(existsSync(path.join(repoRoot, 'scripts', 'review', '2026-12-24T10-00-00-000Z.json'))).toBe(false);
    expect(runCli(['--history', '--history-dir', 'scripts/review']).status).toBe(2);
    expect(runCli(['--history', '--history-dir', path.join(dir, 'nope')]).status).toBe(2);
    const hd = path.join(dir, 'bad');
    mkdirSync(hd);
    writeFileSync(path.join(hd, 'x.json'), '{ not json');
    expect(runCli(['--history', '--history-dir', hd]).status).toBe(2);
    expect(runCli(['--snapshot']).status).toBe(2);
  });

  it('接线：package.json review:debt:snapshot / review:debt:history；真历史目录存在且可读（≥1 份）', async () => {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
    expect(pkg.scripts?.['review:debt:snapshot']).toContain('scripts/review/gate-debt.mjs');
    expect(pkg.scripts?.['review:debt:snapshot']).toContain('--snapshot');
    expect(pkg.scripts?.['review:debt:history']).toContain('scripts/review/gate-debt.mjs');
    expect(pkg.scripts?.['review:debt:history']).toContain('--history');
    expect(existsSync(realHistoryDir)).toBe(true);
    const r = runCli(['--history', '--json']);
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout) as History;
    expect(out.count).toBeGreaterThanOrEqual(1);
    expect(out.count).toBe(readdirSync(realHistoryDir).filter((f) => f.endsWith('.json')).length);
    const { buildDebtHistory } = await load();
    const snaps = readdirSync(realHistoryDir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => JSON.parse(readFileSync(path.join(realHistoryDir, f), 'utf8')));
    expect(buildDebtHistory(snaps).ok).toBe(true);
  });
});
