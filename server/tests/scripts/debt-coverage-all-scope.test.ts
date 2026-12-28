/**
 * 轮 110 · R110-C1（承接 R109-C2）判据：`gate-debt.mjs --coverage` **全量口径**覆盖面。
 *
 * 差距（R109-C2 · 轮 109 收官时发现）：`buildDebtCoverage` 的分母只算 **blocking**
 * （`failOn=P0,P1`）。而真台账现状 `docs/review/gate-debt.json` = 76 条回归 / **blocking 0**
 * （P2 20 / P3 56）→ `ratio` 恒为 1（无事可盖），**76 条未结回归的复现判据覆盖度无人计算**。
 * 轮 109 那 15 份孤儿判据正是因此隐身：两本账都不查非阻断项。
 *
 * 本轮判据钉死（新增字段，**不动**既有 blocking-only 口径）：
 *   1) 既有 `totals.blocking / covered / uncovered / ratio` 语义**逐字段不变**（回归锁）；
 *   2) 全量口径 `allItems / allUnsupported / allCoverable / allCovered /
 *      allCoverableCovered / allRatio / allCoverableRatio` 覆盖**含非阻断**的全部
 *      未结回归条目，键口径仍为 rule+file；
 *   3) **判别力（关键反例）**：零 blocking + 有非阻断时，`ratio` 仍为 1，而 `allRatio`
 *      必须如实反映裸奔 → 任何人把 blocking 过滤搬进全量口径，此例必红；
 *   4) 项目级综合规则（`UNSUPPORTED_RULES`）在全量口径同样单列，不混进可盖分母；
 *   5) `nonBlockingUncovered` 逐条列出非阻断裸奔项（带 unsupportedRule 标记，排序同 uncovered）；
 *   6) 空 items → allItems 0 → allRatio 1（无事可盖）；坏输入仍 ok=false；
 *   7) CLI `--coverage`：`--json` 带新字段、文本含「全量口径」、只读幂等；
 *   8) 真数据自洽：allItems === 台账 items 长度（76）、allCovered + allUncovered === allItems、
 *      allRatio / allCoverableRatio ∈ [0,1]、allItems === blocking + 非阻断条数。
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
const realLedger = path.join(repoRoot, 'docs', 'review', 'gate-debt.json');
const realManifest = path.join(repoRoot, 'docs', 'review', 'repro', 'manifest.json');

type Item = { rule: string; severity: string; file: string; base: number; now: number; delta: number; blocking: boolean };
type Totals = {
  blocking: number;
  covered: number;
  uncovered: number;
  ratio: number;
  manifestEntries: number;
  manifestKeys: number;
  staleManifestKeys: number;
  unsupportedBlocking: number;
  coverable: number;
  coverableCovered: number;
  coverableRatio: number;
  allItems: number;
  allUnsupported: number;
  allCoverable: number;
  allCovered: number;
  allUncovered: number;
  allCoverableCovered: number;
  allRatio: number;
  allCoverableRatio: number;
};
type Cov = {
  ok: boolean;
  reason?: string;
  coverage?: {
    schema: string;
    totals: Totals;
    covered: Array<{ rule: string; file: string; specs: number; unsupportedRule: boolean }>;
    uncovered: Array<{ rule: string; severity: string; file: string; now: number; delta: number; unsupportedRule: boolean }>;
    nonBlockingUncovered: Array<{ rule: string; severity: string; file: string; now: number; delta: number; unsupportedRule: boolean }>;
    stale: string[];
  };
};
type Mod = { buildDebtCoverage: (d: unknown, m: unknown, o?: Record<string, unknown>) => Cov };

const load = async (): Promise<Mod> => (await import(pathToFileURL(libFile).href)) as Mod;
const tmp = (): string => mkdtempSync(path.join(tmpdir(), 'codelens-allcov-'));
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

// 1 blocking（有判据）+ 3 非阻断（1 有判据 / 2 裸奔）
const mixedDebt = debtOf([
  item('L2Q-empty-catch', 'P1', 'a.ts', 2, true),
  item('Q2L-long-line', 'P3', 'c.ts', 1, false),
  item('L2Q-await-in-loop', 'P2', 'd.ts', 4, false),
  item('L2Q-reduce-no-initial', 'P2', 'e.ts', 2, false),
]);
const mixedManifest = manifestOf([spec('L2Q-empty-catch', 'a.ts', 10), spec('Q2L-long-line', 'c.ts', 5)]);

describe('R110-C1 · buildDebtCoverage 全量口径（含非阻断未结回归）', () => {
  it('既有 blocking-only 口径逐字段不变（回归锁）', async () => {
    const { buildDebtCoverage } = await load();
    const t = buildDebtCoverage(mixedDebt, mixedManifest).coverage!.totals;
    expect(t.blocking).toBe(1);
    expect(t.covered).toBe(1);
    expect(t.uncovered).toBe(0);
    expect(t.ratio).toBe(1);
    expect(t.unsupportedBlocking).toBe(0);
    expect(t.coverable).toBe(1);
    expect(t.coverableCovered).toBe(1);
    expect(t.coverableRatio).toBe(1);
  });

  it('全量口径覆盖非阻断：4 项 / 盖 2 / 裸奔 2 / allRatio 0.5', async () => {
    const { buildDebtCoverage } = await load();
    const c = buildDebtCoverage(mixedDebt, mixedManifest).coverage!;
    const t = c.totals;
    expect(t.allItems).toBe(4);
    expect(t.allUnsupported).toBe(0);
    expect(t.allCoverable).toBe(4);
    expect(t.allCovered).toBe(2);
    expect(t.allUncovered).toBe(2);
    expect(t.allCoverableCovered).toBe(2);
    expect(t.allRatio).toBe(0.5);
    expect(t.allCoverableRatio).toBe(0.5);
    // 非阻断裸奔项逐条列出（排序：severity → now 降序 → rule → file）
    expect(c.nonBlockingUncovered.map((u) => u.file)).toEqual(['d.ts', 'e.ts']);
    expect(c.nonBlockingUncovered.every((u) => typeof u.unsupportedRule === 'boolean')).toBe(true);
  });

  it('判别力（关键反例）：零 blocking 时 ratio 仍 1，而 allRatio 必须如实报裸奔', async () => {
    const { buildDebtCoverage } = await load();
    // 真台账的形状：76 条全是 P2/P3 → blocking 0
    const ledgerLike = debtOf([
      item('L2Q-await-in-loop', 'P2', 'x.ts', 1, false),
      item('L2Q-await-in-loop', 'P3', 'y.ts', 1, false),
    ]);
    const c = buildDebtCoverage(ledgerLike, manifestOf([])).coverage!;
    expect(c.totals.blocking).toBe(0);
    expect(c.totals.ratio).toBe(1); // 旧口径：无事可盖（不是本轮要改的语义）
    expect(c.totals.allItems).toBe(2);
    expect(c.totals.allCovered).toBe(0);
    expect(c.totals.allRatio).toBe(0); // 新口径：2 条裸奔，不再被 1 掩盖
    expect(c.nonBlockingUncovered).toHaveLength(2);
  });

  it('项目级综合规则在全量口径同样单列（不计入可盖分母）', async () => {
    const { buildDebtCoverage } = await load();
    const ledgerLike = debtOf([
      item('X2L-cross-hotspot', 'P2', 'h.ts', 3, false),
      item('Q2L-long-line', 'P3', 'c.ts', 1, false),
    ]);
    const c = buildDebtCoverage(ledgerLike, manifestOf([])).coverage!;
    expect(c.totals.allItems).toBe(2);
    expect(c.totals.allUnsupported).toBe(1);
    expect(c.totals.allCoverable).toBe(1);
    expect(c.totals.allRatio).toBe(0);
    expect(c.totals.allCoverableRatio).toBe(0);
    const x2l = c.nonBlockingUncovered!.find((u) => u.rule === 'X2L-cross-hotspot');
    expect(x2l?.unsupportedRule).toBe(true);
  });

  it('空 items → allItems 0 → allRatio 1（无事可盖）；坏输入仍 ok=false', async () => {
    const { buildDebtCoverage } = await load();
    const empty = buildDebtCoverage(debtOf([]), manifestOf([])).coverage!;
    expect(empty.totals.allItems).toBe(0);
    expect(empty.totals.allRatio).toBe(1);
    expect(empty.totals.allCoverableRatio).toBe(1);
    expect(empty.nonBlockingUncovered).toEqual([]);
    expect(buildDebtCoverage(null, mixedManifest).ok).toBe(false);
    expect(buildDebtCoverage({ items: 'x' }, mixedManifest).ok).toBe(false);
    expect(buildDebtCoverage(mixedDebt, { entries: 'x' }).ok).toBe(false);
  });
});

describe('R110-C1 · CLI --coverage 全量口径（只读 · 幂等）', () => {
  it('--json 带新字段；文本含「全量口径」；只读幂等', async () => {
    const dir = tmp();
    const ledger = path.join(dir, 'ledger.json');
    const mf = path.join(dir, 'manifest.json');
    writeFileSync(ledger, JSON.stringify(mixedDebt));
    writeFileSync(mf, JSON.stringify(mixedManifest));
    const before = readFileSync(ledger, 'utf8');
    const filesBefore = readdirSync(dir).sort().join('|');
    const j = runCli(['--coverage', '--ledger', ledger, '--manifest', mf, '--json']);
    expect(j.status, j.stderr).toBe(0);
    const out = JSON.parse(j.stdout) as { totals: Totals; nonBlockingUncovered: unknown[] };
    expect(out.totals.allItems).toBe(4);
    expect(out.totals.allCovered).toBe(2);
    expect(out.totals.allRatio).toBe(0.5);
    expect(out.nonBlockingUncovered).toHaveLength(2);
    const t = runCli(['--coverage', '--ledger', ledger, '--manifest', mf]);
    expect(t.status, t.stderr).toBe(0);
    expect(t.stdout).toContain('全量口径');
    expect(readFileSync(ledger, 'utf8')).toBe(before);
    expect(readdirSync(dir).sort().join('|')).toBe(filesBefore);
  });

  it('真数据自洽：全量口径把 76 条未结回归纳入分母', async () => {
    const { buildDebtCoverage } = await load();
    const ledger = JSON.parse(readFileSync(realLedger, 'utf8')) as { items: Item[] };
    const manifest = JSON.parse(readFileSync(realManifest, 'utf8')) as { entries: unknown[] };
    const c = buildDebtCoverage(ledger, manifest).coverage!;
    const t = c.totals;
    const nonBlocking = ledger.items.filter((i) => !i.blocking).length;
    expect(t.allItems).toBe(ledger.items.length);
    expect(t.allItems).toBe(t.blocking + nonBlocking);
    expect(t.allCovered + t.allUncovered).toBe(t.allItems);
    expect(t.allUnsupported + t.allCoverable).toBe(t.allItems);
    expect(t.allRatio).toBeGreaterThanOrEqual(0);
    expect(t.allRatio).toBeLessThanOrEqual(1);
    expect(t.allCoverableRatio).toBeGreaterThanOrEqual(0);
    expect(t.allCoverableRatio).toBeLessThanOrEqual(1);
    expect(c.nonBlockingUncovered!.length).toBe(t.allUncovered - t.uncovered);
  });
});
