/**
 * 轮 58 · R58-C3 判据：覆盖度「可盖上限」口径（`gate-debt.mjs --coverage` · 差距 4 续）。
 *
 * 差距（R57 剩余风险 ②）：`--coverage` 读数 16 → covered 2 / uncovered 14（ratio 0.125）
 * **没有上限口径** —— 其中 5 条 `X2L-cross-hotspot` 是项目级综合规则（`buildReproSpec`
 * 如实 `unsupported-rule`，protected `repro-test.test.ts` 钉死）→ 本来就不可能有复现判据。
 * 读 ratio 会误判「几乎全裸奔」，而「可盖 11 条里盖了 2 条 = 18.2%」看不见。
 *
 * 本轮判据钉死：
 *   1) `unsupportedBlocking` / `coverable` / `coverableCovered` / `coverableRatio` 口径：
 *      项目级综合规则单列（不是 uncovered 的 footnote），`ratio` 语义不变（仍 covered/blocking）；
 *   2) uncovered 项带 `unsupportedRule` 标记；`opts.unsupportedRules` 可换集合（判据夹具）；
 *   3) 全项目级 → coverable 0 → coverableRatio 1；零 blocking → 全 0 / ratio 1；
 *   4) CLI `--coverage`：`--json` 带新字段；文本明示「可盖上限」+「按设计不生成」；
 *   5) 只读幂等；真数据自洽（blocking 16 → unsupportedBlocking 5 / coverable 11 / coverableCovered 2）；
 *   6) 单一事实源：gate-debt lib 从 repro-spec 导入 UNSUPPORTED_RULES（不抄一份）。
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
const reproLib = path.join(repoRoot, 'scripts', 'review', 'lib', 'repro-spec.mjs');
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
};
type Cov = {
  ok: boolean;
  reason?: string;
  coverage?: {
    schema: string;
    totals: Totals;
    covered: Array<{ rule: string; file: string; specs: number; unsupportedRule: boolean }>;
    uncovered: Array<{ rule: string; severity: string; file: string; now: number; delta: number; unsupportedRule: boolean }>;
    stale: string[];
  };
};
type Mod = { buildDebtCoverage: (d: unknown, m: unknown, o?: Record<string, unknown>) => Cov };

const load = async (): Promise<Mod> => (await import(pathToFileURL(libFile).href)) as Mod;
const tmp = (): string => mkdtempSync(path.join(tmpdir(), 'codelens-cap-'));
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
  item('X2L-cross-hotspot', 'P1', 'h.ts', 4, true),
  item('Q2L-long-line', 'P3', 'c.ts', 1, false),
]);
const manifestFx = manifestOf([spec('L2Q-empty-catch', 'a.ts', 10)]);

describe('R58-C3 · buildDebtCoverage 可盖上限口径（项目级单列）', () => {
  it('项目级综合规则单列：unsupportedBlocking / coverable / coverableRatio；ratio 语义不变', async () => {
    const { buildDebtCoverage } = await load();
    const r = buildDebtCoverage(debtFx, manifestFx);
    expect(r.ok).toBe(true);
    const t = r.coverage!.totals;
    expect(t.blocking).toBe(2);
    expect(t.covered).toBe(1);
    expect(t.ratio).toBe(0.5); // 不变：covered/blocking
    expect(t.unsupportedBlocking).toBe(1);
    expect(t.coverable).toBe(1);
    expect(t.coverableCovered).toBe(1);
    expect(t.coverableRatio).toBe(1);
    const x2l = r.coverage!.uncovered.find((u) => u.rule === 'X2L-cross-hotspot');
    expect(x2l?.unsupportedRule).toBe(true);
    const l2q = r.coverage!.covered[0];
    expect(l2q?.unsupportedRule).toBe(false);
    expect(l2q?.specs).toBe(1);
  });

  it('可盖但未盖 → coverableRatio 0；全项目级 → coverable 0 → coverableRatio 1', async () => {
    const { buildDebtCoverage } = await load();
    const none = buildDebtCoverage(debtOf([item('L2Q-empty-catch', 'P1', 'b.ts', 2, true)]), manifestOf([]));
    expect(none.coverage!.totals.coverable).toBe(1);
    expect(none.coverage!.totals.coverableCovered).toBe(0);
    expect(none.coverage!.totals.coverableRatio).toBe(0);
    const allUnsupported = buildDebtCoverage(debtOf([item('X2L-cross-hotspot', 'P1', 'h.ts', 1, true)]), manifestOf([]));
    expect(allUnsupported.coverage!.totals.coverable).toBe(0);
    expect(allUnsupported.coverage!.totals.coverableRatio).toBe(1);
    expect(allUnsupported.coverage!.totals.ratio).toBe(0);
  });

  it('零 blocking → 新字段全 0 / ratio 1；opts.unsupportedRules 可换集合（夹具）', async () => {
    const { buildDebtCoverage } = await load();
    const zero = buildDebtCoverage(debtOf([item('L2Q-empty-catch', 'P3', 'c.ts', 1, false)]), manifestOf([]));
    expect(zero.coverage!.totals.blocking).toBe(0);
    expect(zero.coverage!.totals.unsupportedBlocking).toBe(0);
    expect(zero.coverage!.totals.coverable).toBe(0);
    expect(zero.coverage!.totals.coverableRatio).toBe(1);
    expect(zero.coverage!.totals.ratio).toBe(1);
    const swapped = buildDebtCoverage(
      debtOf([item('L2Q-empty-catch', 'P1', 'a.ts', 1, true)]),
      manifestOf([]),
      { unsupportedRules: ['L2Q-empty-catch'] },
    );
    expect(swapped.coverage!.totals.unsupportedBlocking).toBe(1);
    expect(swapped.coverage!.totals.coverable).toBe(0);
  });

  it('单一事实源：gate-debt lib 的 UNSUPPORTED_RULES 来自 repro-spec（不抄一份）', async () => {
    const src = readFileSync(libFile, 'utf8');
    expect(src).toContain("import { UNSUPPORTED_RULES } from './repro-spec.mjs'");
    const rep = (await import(pathToFileURL(reproLib).href)) as { UNSUPPORTED_RULES: string[] };
    expect(rep.UNSUPPORTED_RULES).toContain('X2L-cross-hotspot');
    const { buildDebtCoverage } = await load();
    const cov = buildDebtCoverage(debtFx, manifestFx);
    expect(cov.coverage!.totals.unsupportedBlocking).toBe(1);
  });
});

describe('R58-C3 · CLI --coverage 可盖上限（只读 · 幂等）', () => {
  it('--json 带新字段；文本明示「可盖上限」+「按设计不生成」；只读幂等', async () => {
    const dir = tmp();
    const ledger = path.join(dir, 'ledger.json');
    const mf = path.join(dir, 'manifest.json');
    writeFileSync(ledger, JSON.stringify(debtFx));
    writeFileSync(mf, JSON.stringify(manifestFx));
    const before = readFileSync(ledger, 'utf8');
    const filesBefore = readdirSync(dir).sort().join('|');
    const j = runCli(['--coverage', '--ledger', ledger, '--manifest', mf, '--json']);
    expect(j.status, j.stderr).toBe(0);
    const out = JSON.parse(j.stdout) as { totals: Totals };
    expect(out.totals.blocking).toBe(2);
    expect(out.totals.unsupportedBlocking).toBe(1);
    expect(out.totals.coverable).toBe(1);
    expect(out.totals.coverableRatio).toBe(1);
    const t = runCli(['--coverage', '--ledger', ledger, '--manifest', mf]);
    expect(t.status, t.stderr).toBe(0);
    expect(t.stdout).toContain('可盖上限');
    expect(t.stdout).toContain('按设计不生成');
    expect(t.stdout).toContain('项目级综合规则');
    expect(readFileSync(ledger, 'utf8')).toBe(before);
    expect(readdirSync(dir).sort().join('|')).toBe(filesBefore);
  });

  it('真数据自洽（blocking = coverable + unsupportedBlocking；项目级只算 X2L/import-cycle）', async () => {
    const { buildDebtCoverage } = await load();
    const ledger = JSON.parse(readFileSync(realLedger, 'utf8')) as { items: Item[] };
    const manifest = JSON.parse(readFileSync(realManifest, 'utf8')) as { entries: unknown[] };
    const r = buildDebtCoverage(ledger, manifest);
    expect(r.ok).toBe(true);
    const t = r.coverage!.totals;
    expect(t.unsupportedBlocking + t.coverable).toBe(t.blocking);
    expect(t.coverableCovered).toBeLessThanOrEqual(t.covered);
    expect(t.coverableRatio).toBeGreaterThanOrEqual(0);
    expect(t.coverableRatio).toBeLessThanOrEqual(1);
    const blocking = ledger.items.filter((i) => i.blocking);
    const unsupported = blocking.filter((i) => i.rule === 'X2L-cross-hotspot' || i.rule === 'Q2L-import-cycle').length;
    expect(t.unsupportedBlocking).toBe(unsupported);
    expect(t.blocking).toBe(blocking.length);
  });
});
