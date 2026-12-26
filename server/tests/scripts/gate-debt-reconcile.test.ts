/**
 * 轮 57 · R57-C1 判据：gate 债务只读对账（`gate-debt.mjs --reconcile` · 差距 5 回看）。
 *
 * 差距回看（R56-C2 落地台账后）：`compare` 只在 `--out` 覆写台账时顺带算 ——
 * **没有只读对账入口**。后续轮次想对一遍「欠多少、比上轮多了少了」就得覆写台账
 * （R56 剩余风险 ②：快照单份覆盖、无历史留档；`review:debt` 只有 R56 自用 1 次）。
 *
 * 本轮判据钉死：
 *   1) reconcileDebt 纯函数：台账 vs 本轮读数 → 0/0/0/0 = unchanged；四类差异各自计数；
 *   2) CLI `--reconcile`：exit 0 = 0 漂移 / exit 1 = 有漂移 / exit 2 = 错（缺报告 / 缺台账）；
 *   3) 只读：不写台账（逐字节不变）、不新增文件；
 *   4) 护栏：--ledger 指向 review-baseline.json → exit 2（台账绝不改基线）；
 *   5) 接线：根 package.json 的 review:debt:reconcile；真台账可自对账 0/0/0/0。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const libFile = path.join(repoRoot, 'scripts', 'review', 'lib', 'gate-debt.mjs');
const cliFile = path.join(repoRoot, 'scripts', 'review', 'gate-debt.mjs');
const baselinePath = path.join(repoRoot, 'scripts', 'review', 'review-baseline.json');
const realLedger = path.join(repoRoot, 'docs', 'review', 'gate-debt.json');

type Reg = { rule: string; severity: string; file: string; base: number; now: number; delta: number };
type Item = Reg & { blocking: boolean };
type Debt = { schema: string; snapshotAt: string; items: Item[]; totals: { regressions: number; blocking: number } };
type Rec = {
  ok: boolean;
  unchanged?: boolean;
  counts?: { added: number; grown: number; shrunk: number; cleared: number };
  added?: Item[];
  grown?: Item[];
  shrunk?: Item[];
  cleared?: Item[];
};
type Mod = {
  RECONCILE_SCHEMA: string;
  buildGateDebt: (r: unknown, o?: Record<string, unknown>) => { ok: boolean; debt?: Debt; reason?: string };
  reconcileDebt: (ledger: unknown, next: unknown) => Rec;
};

const load = async (): Promise<Mod> => (await import(pathToFileURL(libFile).href)) as Mod;
const tmp = (): string => mkdtempSync(path.join(tmpdir(), 'codelens-reconcile-'));

const report = (regs: Reg[]): unknown => ({
  schema: 'codelens-cross-review/v1',
  generatedAt: '2026-12-24T00:00:00.000Z',
  commit: 'abc1234',
  branch: 'main',
  gate: {
    passed: regs.filter((r) => r.severity === 'P0' || r.severity === 'P1').length === 0,
    failOn: ['P0', 'P1'],
    blockingCount: 0,
    regressions: regs,
  },
});
const reg = (rule: string, sev: string, file: string, base: number, now: number): Reg => ({
  rule,
  severity: sev,
  file,
  base,
  now,
  delta: now - base,
});
const runCli = (args: string[]) =>
  spawnSync(process.execPath, [cliFile, ...args], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });

describe('R57-C1 · reconcileDebt（只读对账 · 差距 5 回看）', () => {
  it('台账 == 本轮读数 → unchanged（0/0/0/0）；schema 常量存在', async () => {
    const mod = await load();
    expect(typeof mod.RECONCILE_SCHEMA).toBe('string');
    const debt = mod.buildGateDebt(report([reg('L2Q-empty-catch', 'P1', 'a.ts', 0, 3), reg('Q2L-long-line', 'P3', 'b.ts', 1, 2)])).debt as Debt;
    const r = mod.reconcileDebt(debt, debt);
    expect(r.ok).toBe(true);
    expect(r.unchanged).toBe(true);
    expect(r.counts).toEqual({ added: 0, grown: 0, shrunk: 0, cleared: 0 });
  });

  it('有变化 → unchanged=false，四类差异各自计数（键 = rule+file，与 gate 同口径）', async () => {
    const { buildGateDebt, reconcileDebt } = await load();
    const prev = buildGateDebt(report([reg('R1', 'P1', 'f1.ts', 0, 3), reg('R2', 'P2', 'f2.ts', 0, 2)])).debt as Debt;
    const next = buildGateDebt(report([reg('R1', 'P1', 'f1.ts', 0, 1), reg('R3', 'P1', 'f3.ts', 0, 2)])).debt as Debt;
    const r = reconcileDebt(prev, next);
    expect(r.ok).toBe(true);
    expect(r.unchanged).toBe(false);
    expect(r.counts).toEqual({ added: 1, grown: 0, shrunk: 1, cleared: 1 });
    expect(r.added?.[0]?.rule).toBe('R3');
    expect(r.cleared?.[0]?.rule).toBe('R2');
  });

  it('坏台账 / 坏读数 → ok=false（不假装一致）', async () => {
    const { buildGateDebt, reconcileDebt } = await load();
    const next = buildGateDebt(report([reg('R1', 'P1', 'f1.ts', 0, 1)])).debt as Debt;
    expect(reconcileDebt(null, next).ok).toBe(false);
    expect(reconcileDebt({ items: 'nope' }, next).ok).toBe(false);
    expect(reconcileDebt(next, { items: null }).ok).toBe(false);
  });
});

describe('R57-C1 · CLI --reconcile（只读 · exit 0/1/2）', () => {
  it('无漂移 → exit 0，--json 机读（schema / unchanged / counts）', async () => {
    const dir = tmp();
    const rp = path.join(dir, 'report.json');
    writeFileSync(rp, JSON.stringify(report([reg('L2Q-empty-catch', 'P1', 'a.ts', 0, 3)])));
    const ledger = path.join(dir, 'ledger.json');
    expect(runCli(['--report', rp, '--out', ledger]).status).toBe(0);
    const r = runCli(['--reconcile', '--report', rp, '--ledger', ledger, '--json']);
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout) as { schema: string; unchanged: boolean; counts: Record<string, number>; ledger: string };
    expect(out.schema).toBe('codelens-gate-debt-reconcile/v1');
    expect(out.unchanged).toBe(true);
    expect(out.counts).toEqual({ added: 0, grown: 0, shrunk: 0, cleared: 0 });
    expect(out.ledger).toContain('ledger.json');
  });

  it('有漂移 → exit 1；只读：台账逐字节不变、目录不新增文件', async () => {
    const dir = tmp();
    const rp = path.join(dir, 'report.json');
    writeFileSync(rp, JSON.stringify(report([reg('L2Q-empty-catch', 'P1', 'a.ts', 0, 3)])));
    const ledger = path.join(dir, 'ledger.json');
    expect(runCli(['--report', rp, '--out', ledger]).status).toBe(0);
    const before = readFileSync(ledger, 'utf8');
    const filesBefore = readdirSync(dir).sort().join('|');
    writeFileSync(rp, JSON.stringify(report([reg('L2Q-empty-catch', 'P1', 'a.ts', 0, 5), reg('Q2L-long-line', 'P3', 'n.ts', 0, 1)])));
    const r = runCli(['--reconcile', '--report', rp, '--ledger', ledger, '--json']);
    expect(r.status).toBe(1);
    const out = JSON.parse(r.stdout) as { unchanged: boolean; counts: Record<string, number> };
    expect(out.unchanged).toBe(false);
    expect(out.counts.added).toBe(1);
    expect(out.counts.grown).toBe(1);
    expect(readFileSync(ledger, 'utf8')).toBe(before);
    expect(readdirSync(dir).sort().join('|')).toBe(filesBefore);
  });

  it('护栏：--ledger 指向 review-baseline.json → exit 2；缺 --report / 台账缺失 → exit 2', async () => {
    const dir = tmp();
    const rp = path.join(dir, 'report.json');
    writeFileSync(rp, JSON.stringify(report([reg('L2Q-empty-catch', 'P1', 'a.ts', 0, 3)])));
    const baseBefore = readFileSync(baselinePath, 'utf8');
    const onBaseline = runCli(['--reconcile', '--report', rp, '--ledger', baselinePath]);
    expect(onBaseline.status).toBe(2);
    expect(readFileSync(baselinePath, 'utf8')).toBe(baseBefore);
    expect(runCli(['--reconcile']).status).toBe(2);
    const missing = runCli(['--reconcile', '--report', rp, '--ledger', path.join(dir, 'nope.json')]);
    expect(missing.status).toBe(2);
  });

  it('接线：package.json review:debt:reconcile；真台账可自对账 0/0/0/0', async () => {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
    expect(pkg.scripts?.['review:debt:reconcile']).toContain('scripts/review/gate-debt.mjs');
    expect(pkg.scripts?.['review:debt:reconcile']).toContain('--reconcile');
    const { reconcileDebt } = await load();
    const real = JSON.parse(readFileSync(realLedger, 'utf8')) as Debt;
    expect(Array.isArray(real.items)).toBe(true);
    const r = reconcileDebt(real, { items: real.items });
    expect(r.ok).toBe(true);
    expect(r.unchanged).toBe(true);
  });
});
