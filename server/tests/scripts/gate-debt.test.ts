/**
 * 轮 56 · R56-C2 判据：gate 债务只读台账（`gate-debt.mjs` · 对标差距 5）。
 *
 * 差距：`cross-review --gate` 已能产 `gate.regressions[]`（rule / severity / file /
 * base / now / delta）—— R55 实跑 91 回归 / 16 阻断，但只在 stdout 与一次性 JSON 里；
 * 没有台账、没有快照时间、没有轮次间对账（Sonar risky releases 用数据替代轶事 /
 * Semgrep Autotriage 降积压的前提是先有可对账的账）。
 *
 * 本轮判据钉死：
 *   1) 聚簇口径 = gate 自己的 rule+file（与 gate 同口径）；blocking 按 failOn（默认 P0,P1）；
 *   2) 报告没有 gate 结果 → 如实 no-gate（不假装 0 债务）；
 *   3) 对账 compareDebt：新增 / 增长 / 缩小 / 清零 四类；
 *   4) 只读护栏：--out 指向 review-baseline.json → exit 2 拒绝（台账绝不改基线）；
 *   5) 快照带 snapshotAt / commit；同 out 二次运行自动与上一份对账；
 *   6) 接线：根 package.json 的 review:debt；真台账 docs/review/gate-debt.json 常驻。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const libFile = path.join(repoRoot, 'scripts', 'review', 'lib', 'gate-debt.mjs');
const cliFile = path.join(repoRoot, 'scripts', 'review', 'gate-debt.mjs');
const baselinePath = path.join(repoRoot, 'scripts', 'review', 'review-baseline.json');
const realDebt = path.join(repoRoot, 'docs', 'review', 'gate-debt.json');

type Reg = { rule: string; severity: string; file: string; base: number; now: number; delta: number };
type Item = Reg & { blocking: boolean };
type Debt = {
  schema: string;
  snapshotAt: string;
  commit: string;
  failOn: string[];
  totals: { regressions: number; blocking: number; bySeverity: Record<string, number> };
  byRule: Array<{ rule: string; severity: string; count: number; delta: number; blocking: number }>;
  items: Item[];
};
type Cmp = { ok: boolean; counts?: Record<string, number>; added?: Item[]; cleared?: Item[] };
type Mod = {
  DEBT_SCHEMA: string;
  buildGateDebt: (r: unknown, o?: Record<string, unknown>) => { ok: boolean; debt?: Debt; reason?: string };
  compareDebt: (prev: unknown, next: unknown) => Cmp;
};

const load = async (): Promise<Mod> => (await import(pathToFileURL(libFile).href)) as Mod;
const tmp = (): string => mkdtempSync(path.join(tmpdir(), 'codelens-debt-'));

const report = (regs: Reg[]): unknown => ({
  schema: 'codelens-cross-review/v1',
  generatedAt: '2026-12-24T00:00:00.000Z',
  commit: 'abc1234',
  branch: 'main',
  gate: { passed: regs.filter((r) => r.severity === 'P0' || r.severity === 'P1').length === 0, failOn: ['P0', 'P1'], blockingCount: 0, regressions: regs },
});
const reg = (rule: string, sev: string, file: string, base: number, now: number): Reg => ({ rule, severity: sev, file, base, now, delta: now - base });

describe('R56-C2 · buildGateDebt（rule+file 聚簇 · blocking 按 failOn）', () => {
  it('聚簇同口径：totals / byRule / items（blocking 优先）', async () => {
    const { buildGateDebt } = await load();
    const r = buildGateDebt(report([reg('L2Q-empty-catch', 'P1', 'a.ts', 0, 3), reg('L2Q-empty-catch', 'P1', 'b.ts', 1, 2), reg('Q2L-long-line', 'P3', 'c.ts', 0, 1)]));
    expect(r.ok).toBe(true);
    const d = r.debt as Debt;
    expect(d.totals.regressions).toBe(3);
    expect(d.totals.blocking).toBe(2);
    expect(d.totals.bySeverity).toEqual({ P1: 2, P3: 1 });
    expect(d.byRule[0]?.rule).toBe('L2Q-empty-catch');
    expect(d.byRule[0]?.count).toBe(2);
    expect(d.byRule[0]?.blocking).toBe(2);
    expect(d.items[0]?.blocking).toBe(true);
    expect(d.items[2]?.blocking).toBe(false);
    expect(typeof d.snapshotAt).toBe('string');
    expect(d.commit).toBe('abc1234');
  });

  it('报告没有 gate 结果 → 如实 no-gate（不假装 0 债务）；空 regressions 是合法零债', async () => {
    const { buildGateDebt } = await load();
    expect(buildGateDebt({ findings: [] }).reason).toBe('no-gate');
    expect(buildGateDebt({ gate: {} }).reason).toBe('no-gate');
    const zero = buildGateDebt(report([]));
    expect(zero.ok).toBe(true);
    expect(zero.debt?.totals.regressions).toBe(0);
    expect(zero.debt?.totals.blocking).toBe(0);
  });
});

describe('R56-C2 · compareDebt（轮次间对账：新增/增长/缩小/清零）', () => {
  it('四类差异各自计数', async () => {
    const { compareDebt } = await load();
    const prev = { items: [reg('R1', 'P1', 'f1.ts', 0, 3), reg('R2', 'P2', 'f2.ts', 0, 2)] };
    const next = { items: [reg('R1', 'P1', 'f1.ts', 0, 1), reg('R3', 'P1', 'f3.ts', 0, 2)] };
    const c = compareDebt(prev, next);
    expect(c.ok).toBe(true);
    expect(c.counts?.shrunk).toBe(1);
    expect(c.counts?.cleared).toBe(1);
    expect(c.counts?.added).toBe(1);
    expect(c.counts?.grown).toBe(0);
    expect(c.added?.[0]?.rule).toBe('R3');
    expect(c.cleared?.[0]?.rule).toBe('R2');
    expect(compareDebt(null, next).ok).toBe(false);
  });
});

describe('R56-C2 · CLI（只读护栏 · 自动对账 · 接线）', () => {
  it('首次快照 → 写台账（schema/totals）；改报告再跑 → compare 出现', async () => {
    const dir = tmp();
    const rp = path.join(dir, 'report.json');
    const out = path.join(dir, 'debt.json');
    writeFileSync(rp, JSON.stringify(report([reg('L2Q-empty-catch', 'P1', 'a.ts', 0, 3)])));
    const first = spawnSync(process.execPath, [cliFile, '--report', rp, '--out', out], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });
    expect(first.status, first.stderr).toBe(0);
    const d1 = JSON.parse(readFileSync(out, 'utf8')) as Debt & { compare: { first?: boolean } };
    expect(d1.schema).toBe('codelens-gate-debt/v1');
    expect(d1.totals.regressions).toBe(1);
    expect(d1.compare.first).toBe(true);
    writeFileSync(rp, JSON.stringify(report([reg('L2Q-empty-catch', 'P1', 'a.ts', 0, 5), reg('Q2L-long-line', 'P3', 'n.ts', 0, 1)])));
    const second = spawnSync(process.execPath, [cliFile, '--report', rp, '--out', out], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });
    expect(second.status, second.stderr).toBe(0);
    const d2 = JSON.parse(readFileSync(out, 'utf8')) as Debt & { compare: { counts?: Record<string, number> } };
    expect(d2.totals.regressions).toBe(2);
    expect(d2.compare.counts?.added).toBe(1);
    expect(d2.compare.counts?.grown).toBe(1);
  });

  it('护栏：--out 指向 review-baseline.json → exit 2 拒绝，基线逐字节不变', async () => {
    const dir = tmp();
    const rp = path.join(dir, 'report.json');
    writeFileSync(rp, JSON.stringify(report([reg('L2Q-empty-catch', 'P1', 'a.ts', 0, 3)])));
    const before = readFileSync(baselinePath, 'utf8');
    const r = spawnSync(process.execPath, [cliFile, '--report', rp, '--out', baselinePath], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });
    expect(r.status).toBe(2);
    expect(readFileSync(baselinePath, 'utf8')).toBe(before);
  });

  it('缺 --report / 报告无 gate → exit 2；--check 自检 exit 0', async () => {
    const dir = tmp();
    const rp = path.join(dir, 'report.json');
    writeFileSync(rp, JSON.stringify({ findings: [] }));
    const noGate = spawnSync(process.execPath, [cliFile, '--report', rp, '--out', path.join(dir, 'x.json')], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });
    expect(noGate.status).toBe(2);
    const noReport = spawnSync(process.execPath, [cliFile], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });
    expect(noReport.status).toBe(2);
    const check = spawnSync(process.execPath, [cliFile, '--check'], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });
    expect(check.status, check.stderr).toBe(0);
    expect(check.stdout).toContain('[OK]');
  });

  it('接线：package.json review:debt；真台账 docs/review/gate-debt.json 常驻且 schema 合法', async () => {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
    expect(pkg.scripts?.['review:debt']).toContain('scripts/review/gate-debt.mjs');
    expect(existsSync(realDebt)).toBe(true);
    const d = JSON.parse(readFileSync(realDebt, 'utf8')) as Debt;
    expect(d.schema).toBe('codelens-gate-debt/v1');
    expect(d.totals.regressions).toBe(d.items.length);
    expect(d.totals.blocking).toBe(d.items.filter((i) => i.blocking).length);
  });
});
