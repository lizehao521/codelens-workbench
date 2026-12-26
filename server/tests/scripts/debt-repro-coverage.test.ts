/**
 * 轮 57 · R57-C3 判据：gate 债务 ↔ 复现判据覆盖度（`gate-debt.mjs --coverage` · 差距 4 续）。
 *
 * 差距（R56 剩余风险 ⑤）：`docs/review/gate-debt.json`（91 回归 / 16 阻断）与
 * `docs/review/repro/manifest.json`（12 条复现判据）**没打通** —— 「哪些阻断项有
 * 复现判据、哪些裸奔」只能手算（本轮手算：16 blocking → covered 2 / uncovered 14）。
 *
 * 本轮判据钉死：
 *   1) 覆盖 = manifest 里有同 (rule,file) 的 spec（与 gate 的 rule+file 口径一致；
 *      行级不要求 —— 行号漂移时仍算覆盖，仍红状态由 `--verify` 回答）；
 *   2) 只算 blocking 条目（按 debt.items[].blocking，与台账同口径）；
 *   3) stale = manifest 键不在债务 items 里（债务只含 regression）；单列不混进 uncovered；
 *   4) 空 manifest → covered 0；零 blocking → ratio 1（无事可盖）；
 *   5) CLI `--coverage`：只读（台账 / manifest 逐字节不变、不新增文件）、幂等、exit 0 报告 / exit 2 错；
 *   6) 护栏：--ledger 指向 review-baseline.json → exit 2；接线：package.json review:debt:coverage。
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
const realManifest = path.join(repoRoot, 'docs', 'review', 'repro', 'manifest.json');

type Item = { rule: string; severity: string; file: string; base: number; now: number; delta: number; blocking: boolean };
type Cov = {
  ok: boolean;
  reason?: string;
  coverage?: {
    schema: string;
    totals: { blocking: number; covered: number; uncovered: number; ratio: number; manifestEntries: number; manifestKeys: number; staleManifestKeys: number };
    covered: Array<{ rule: string; file: string; specs: number }>;
    uncovered: Array<{ rule: string; severity: string; file: string; now: number; delta: number }>;
    stale: string[];
  };
};
type Mod = { COVERAGE_SCHEMA: string; buildDebtCoverage: (d: unknown, m: unknown) => Cov };

const load = async (): Promise<Mod> => (await import(pathToFileURL(libFile).href)) as Mod;
const tmp = (): string => mkdtempSync(path.join(tmpdir(), 'codelens-cov-'));
const runCli = (args: string[]) =>
  spawnSync(process.execPath, [cliFile, ...args], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });

const item = (rule: string, sev: string, file: string, now: number, blocking: boolean): Item => ({
  rule,
  severity: sev,
  file,
  base: 0,
  now,
  delta: now,
  blocking,
});
const debtOf = (items: Item[]) => ({ schema: 'codelens-gate-debt/v1', items });
const spec = (rule: string, file: string, line: number) => ({ slug: `${rule}__${line}`, spec: { schema: 'codelens-repro/v1', rule, file, line } });
const manifestOf = (entries: Array<{ slug: string; spec: { schema: string; rule: string; file: string; line: number } }>) => ({
  schema: 'codelens-repro-manifest/v1',
  entries,
});

const debtFx = debtOf([
  item('L2Q-empty-catch', 'P1', 'a.ts', 3, true),
  item('L2Q-empty-catch', 'P1', 'b.ts', 2, true),
  item('Q2L-long-line', 'P3', 'c.ts', 1, false),
]);
const manifestFx = manifestOf([
  spec('L2Q-empty-catch', 'a.ts', 10),
  spec('L2Q-empty-catch', 'a.ts', 20),
  spec('Q2L-long-line', 'c.ts', 5),
  spec('L2Q-empty-catch', 'z.ts', 1),
]);

describe('R57-C3 · buildDebtCoverage（blocking ↔ manifest · rule+file 覆盖）', () => {
  it('覆盖按 rule+file（行级不要求）：covered / uncovered / ratio / specs 计数', async () => {
    const mod = await load();
    expect(typeof mod.COVERAGE_SCHEMA).toBe('string');
    const r = mod.buildDebtCoverage(debtFx, manifestFx);
    expect(r.ok).toBe(true);
    const c = r.coverage!;
    expect(c.schema).toBe('codelens-debt-repro-coverage/v1');
    expect(c.totals.blocking).toBe(2);
    expect(c.totals.covered).toBe(1);
    expect(c.totals.uncovered).toBe(1);
    expect(c.totals.ratio).toBe(0.5);
    expect(c.covered[0]).toMatchObject({ rule: 'L2Q-empty-catch', file: 'a.ts', specs: 2 });
    expect(c.uncovered[0]).toMatchObject({ rule: 'L2Q-empty-catch', file: 'b.ts', now: 2 });
  });

  it('只算 blocking；stale = manifest 键不在债务里（单列，不混进 uncovered）', async () => {
    const { buildDebtCoverage } = await load();
    const c = buildDebtCoverage(debtFx, manifestFx).coverage!;
    expect(c.uncovered.every((u) => u.file !== 'c.ts')).toBe(true); // 非阻断不参与
    expect(c.stale).toEqual(['L2Q-empty-catch@@z.ts']);
    expect(c.totals.staleManifestKeys).toBe(1);
    expect(c.totals.manifestEntries).toBe(4);
    expect(c.totals.manifestKeys).toBe(3);
  });

  it('空 manifest → covered 0 / ratio 0；零 blocking → ratio 1（无事可盖）', async () => {
    const { buildDebtCoverage } = await load();
    const r0 = buildDebtCoverage(debtOf([item('X', 'P1', 'a.ts', 1, true)]), manifestOf([])).coverage!;
    expect(r0.totals.covered).toBe(0);
    expect(r0.totals.uncovered).toBe(1);
    expect(r0.totals.ratio).toBe(0);
    const r1 = buildDebtCoverage(debtOf([item('X', 'P3', 'a.ts', 1, false)]), manifestOf([])).coverage!;
    expect(r1.totals.blocking).toBe(0);
    expect(r1.totals.ratio).toBe(1);
  });

  it('坏输入 → ok=false（bad-debt / bad-manifest，不假装全覆盖）', async () => {
    const { buildDebtCoverage } = await load();
    expect(buildDebtCoverage(null, manifestFx).ok).toBe(false);
    expect(buildDebtCoverage({ items: 'x' }, manifestFx).ok).toBe(false);
    expect(buildDebtCoverage(debtFx, { entries: 'x' }).ok).toBe(false);
    expect(buildDebtCoverage(debtFx, null).ok).toBe(false);
  });
});

describe('R57-C3 · CLI --coverage（只读 · 幂等 · exit 0/2）', () => {
  it('fixture 台账 + manifest → exit 0，--json 与纯函数同口径', async () => {
    const dir = tmp();
    const ledger = path.join(dir, 'ledger.json');
    const mf = path.join(dir, 'manifest.json');
    writeFileSync(ledger, JSON.stringify(debtFx));
    writeFileSync(mf, JSON.stringify(manifestFx));
    const r = runCli(['--coverage', '--ledger', ledger, '--manifest', mf, '--json']);
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout) as { schema: string; totals: Record<string, number>; ledger: string; manifest: string };
    expect(out.schema).toBe('codelens-debt-repro-coverage/v1');
    expect(out.totals.blocking).toBe(2);
    expect(out.totals.covered).toBe(1);
    expect(out.totals.uncovered).toBe(1);
    expect(out.totals.ratio).toBe(0.5);
    expect(out.ledger).toContain('ledger.json');
    expect(out.manifest).toContain('manifest.json');
  });

  it('只读 + 幂等：台账 / manifest 逐字节不变、不新增文件；二跑 totals 相同', async () => {
    const dir = tmp();
    const ledger = path.join(dir, 'ledger.json');
    const mf = path.join(dir, 'manifest.json');
    writeFileSync(ledger, JSON.stringify(debtFx));
    writeFileSync(mf, JSON.stringify(manifestFx));
    const beforeL = readFileSync(ledger, 'utf8');
    const beforeM = readFileSync(mf, 'utf8');
    const filesBefore = readdirSync(dir).sort().join('|');
    const a = runCli(['--coverage', '--ledger', ledger, '--manifest', mf, '--json']);
    const b = runCli(['--coverage', '--ledger', ledger, '--manifest', mf, '--json']);
    expect(a.status, a.stderr).toBe(0);
    expect(b.status, b.stderr).toBe(0);
    expect(JSON.parse(a.stdout).totals).toEqual(JSON.parse(b.stdout).totals);
    expect(readFileSync(ledger, 'utf8')).toBe(beforeL);
    expect(readFileSync(mf, 'utf8')).toBe(beforeM);
    expect(readdirSync(dir).sort().join('|')).toBe(filesBefore);
  });

  it('护栏：--ledger 指向 review-baseline.json → exit 2；缺 manifest / 坏 JSON → exit 2', async () => {
    const dir = tmp();
    const mf = path.join(dir, 'manifest.json');
    writeFileSync(mf, JSON.stringify(manifestFx));
    const baseBefore = readFileSync(baselinePath, 'utf8');
    const onBaseline = runCli(['--coverage', '--ledger', baselinePath, '--manifest', mf]);
    expect(onBaseline.status).toBe(2);
    expect(readFileSync(baselinePath, 'utf8')).toBe(baseBefore);
    const missing = runCli(['--coverage', '--ledger', path.join(dir, 'nope.json'), '--manifest', mf]);
    expect(missing.status).toBe(2);
    const badManifest = path.join(dir, 'bad.json');
    writeFileSync(badManifest, '{ not json');
    const ledger = path.join(dir, 'ledger.json');
    writeFileSync(ledger, JSON.stringify(debtFx));
    expect(runCli(['--coverage', '--ledger', ledger, '--manifest', badManifest]).status).toBe(2);
  });

  it('接线：package.json review:debt:coverage；真台账 + 真 manifest 覆盖度自洽', async () => {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
    expect(pkg.scripts?.['review:debt:coverage']).toContain('scripts/review/gate-debt.mjs');
    expect(pkg.scripts?.['review:debt:coverage']).toContain('--coverage');
    const { buildDebtCoverage } = await load();
    const ledger = JSON.parse(readFileSync(realLedger, 'utf8')) as { items: Item[] };
    const manifest = JSON.parse(readFileSync(realManifest, 'utf8')) as { entries: unknown[] };
    const r = buildDebtCoverage(ledger, manifest);
    expect(r.ok).toBe(true);
    const c = r.coverage!;
    const blocking = ledger.items.filter((i) => i.blocking).length;
    expect(c.totals.blocking).toBe(blocking);
    expect(c.totals.covered + c.totals.uncovered).toBe(blocking);
    expect(c.totals.ratio).toBeCloseTo(blocking === 0 ? 1 : c.totals.covered / blocking, 3);
  });
});
