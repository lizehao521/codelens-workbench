/**
 * 轮 57 · R57-C2 判据：复现判据「行号漂移」识别（`--verify` 的 drifted · 差距 11）。
 *
 * 差距（Semgrep Mandoline 路径级复现）：CodeLens 复现判据锚 file:line（R55）。
 * rule-hit 判据若「该行不再命中」就转绿 —— 但修复把代码往下挪了几行、同一条规则
 * 还在同文件别处命中时，判据会**提前转绿**（R55 剩余风险 ①）。R56 的 `--verify`
 * 把「不再红」一律记 `fixed`（exit 1 要人确认，但没有证据说明「可能是漂移」）。
 *
 * 本轮判据钉死：
 *   1) runReproSpec rule-hit 返回 otherLines（同文件其他命中行，升序去重）；
 *   2) verifyManifest：不再红 + 同规则仍命中同文件其他行 → state='drifted'（不销账）；
 *      真修好（无其他命中）→ 'fixed'；仍红 → 'still-red' 不变；
 *   3) counts 形状不变（{entries, stillRed, fixed, error}，fixed 含 drifted）——
 *      protected 的 R56 判据 `toEqual(counts)` 不被破坏；`drifted` 单列；
 *   4) metric 判据不受影响（symbol 锚，不看行号漂移）；
 *   5) CLI `--verify`：drifted → [DRIFTED] + exit 1；--json 带 drifted；
 *   6) 真 manifest：drifted 是数组、stillRed + fixed + error === entries。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const libFile = path.join(repoRoot, 'scripts', 'review', 'lib', 'repro-spec.mjs');
const cliFile = path.join(repoRoot, 'scripts', 'review', 'repro-test.mjs');
const realManifest = path.join(repoRoot, 'docs', 'review', 'repro', 'manifest.json');

type Spec = { schema: string; rule: string; file: string; line: number; symbol?: string; kind: string; metric?: Record<string, unknown> };
type VEntry = { slug: string; state: string; detail: string; rule?: string; file?: string; line?: number | null };
type VResult = {
  ok: boolean;
  counts: { entries: number; stillRed: number; fixed: number; error: number };
  entries: VEntry[];
  drifted?: Array<{ slug: string; rule: string; file: string; line: number | null; otherLines: number[] }>;
};
type Mod = {
  buildReproSpec: (f: { rule: string; file: string; line: number; symbol?: string }) => { ok: boolean; spec?: Spec };
  runReproSpec: (s: Spec, o?: { root?: string }) => { ok: boolean; kind: string; detail: string; otherLines?: number[] };
  verifyManifest: (m: unknown, o?: { root?: string }) => VResult;
};

const load = async (): Promise<Mod> => (await import(pathToFileURL(libFile).href)) as Mod;
const tmp = (): string => mkdtempSync(path.join(tmpdir(), 'codelens-drift-'));

/** 两个空 catch（行 4 与行 9）；logFirst=true 时只修第一个（行 9 仍命中 = 漂移）。 */
const twoCatches = (logFirst: boolean): string =>
  [
    'export function f(): number {',
    '  try {',
    '    return 1;',
    '  } catch (e) {',
    logFirst ? '    console.error(e);' : '',
    '  }',
    '  try {',
    '    return 2;',
    '  } catch (e) {',
    '  }',
    '  return 0;',
    '}',
  ].join('\n') + '\n';

const fatSource = (name: string): string => {
  const body = Array.from({ length: 16 }, (_, i) => `  if (x === ${i}) return ${i};`).join('\n');
  return `export function ${name}(x: number): number {\n${body}\n  return -1;\n}\n`;
};
const slimSource = (name: string): string => `export function ${name}(x: number): number {\n  return x + 1;\n}\n`;

const manifestFor = (specs: Spec[]): { schema: string; entries: Array<{ slug: string; spec: Spec }> } => ({
  schema: 'codelens-repro-manifest/v1',
  entries: specs.map((spec, i) => ({ slug: `s${i}`, spec })),
});

describe('R57-C2 · runReproSpec 的 otherLines（同文件其他命中行）', () => {
  it('该行仍命中 → otherLines 列出同文件其他行（升序去重）', async () => {
    const { buildReproSpec, runReproSpec } = await load();
    const file = path.join(tmp(), 'two.ts');
    writeFileSync(file, twoCatches(false));
    const built = buildReproSpec({ rule: 'L2Q-empty-catch', file, line: 4, symbol: 'f' });
    const r = runReproSpec(built.spec as Spec, { root: repoRoot });
    expect(r.ok).toBe(false);
    expect(r.otherLines).toEqual([9]);
  });

  it('该行不再命中、别处仍命中 → ok=true 且 otherLines 非空（漂移信号）', async () => {
    const { buildReproSpec, runReproSpec } = await load();
    const file = path.join(tmp(), 'two.ts');
    writeFileSync(file, twoCatches(true));
    const built = buildReproSpec({ rule: 'L2Q-empty-catch', file, line: 4, symbol: 'f' });
    const r = runReproSpec(built.spec as Spec, { root: repoRoot });
    expect(r.ok).toBe(true);
    expect(r.otherLines).toEqual([9]);
  });
});

describe('R57-C2 · verifyManifest 的 drifted（不再红 ≠ 真修）', () => {
  it('只修锚点行、同规则仍命中同文件其他行 → drifted（ok=false，不销账）', async () => {
    const { buildReproSpec, verifyManifest } = await load();
    const file = path.join(tmp(), 'two.ts');
    writeFileSync(file, twoCatches(true));
    const spec = buildReproSpec({ rule: 'L2Q-empty-catch', file, line: 4, symbol: 'f' }).spec as Spec;
    const r = verifyManifest(manifestFor([spec]), { root: repoRoot });
    expect(r.counts).toEqual({ entries: 1, stillRed: 0, fixed: 1, error: 0 });
    expect(r.ok).toBe(false);
    expect(r.entries[0]?.state).toBe('drifted');
    expect(r.drifted?.length).toBe(1);
    expect(r.drifted?.[0]?.otherLines).toEqual([9]);
    expect(r.drifted?.[0]?.rule).toBe('L2Q-empty-catch');
  });

  it('两处都修好 → fixed（drifted 为空）；仍红 → still-red 不变', async () => {
    const { buildReproSpec, verifyManifest } = await load();
    const file = path.join(tmp(), 'two.ts');
    const spec = buildReproSpec({ rule: 'L2Q-empty-catch', file, line: 4, symbol: 'f' }).spec as Spec;
    writeFileSync(file, twoCatches(false));
    const red = verifyManifest(manifestFor([spec]), { root: repoRoot });
    expect(red.entries[0]?.state).toBe('still-red');
    expect(red.counts.stillRed).toBe(1);
    expect(red.drifted).toEqual([]);
    writeFileSync(file, 'export function f(): number {\n  try {\n    return 1;\n  } catch (e) {\n    console.error(e);\n  }\n  return 0;\n}\n');
    const fixed = verifyManifest(manifestFor([spec]), { root: repoRoot });
    expect(fixed.entries[0]?.state).toBe('fixed');
    expect(fixed.counts.fixed).toBe(1);
    expect(fixed.drifted).toEqual([]);
  });

  it('metric 判据不受漂移影响：函数还在且低于阈值 → fixed（drifted 空）', async () => {
    const { verifyManifest } = await load();
    const file = path.join(tmp(), 'fat.ts');
    writeFileSync(file, slimSource('fat'));
    const spec: Spec = {
      schema: 'codelens-repro/v1',
      rule: 'Q2L-high-cyclomatic',
      file,
      line: 1,
      symbol: 'fat',
      kind: 'metric',
      metric: { name: 'cyclomatic', thresholdKey: 'HIGH_CYCLOMATIC', threshold: 16, op: '<' },
    };
    const r = verifyManifest(manifestFor([spec]), { root: repoRoot });
    expect(r.entries[0]?.state).toBe('fixed');
    expect(r.drifted).toEqual([]);
    writeFileSync(file, fatSource('fat'));
    expect(verifyManifest(manifestFor([spec]), { root: repoRoot }).entries[0]?.state).toBe('still-red');
  });
});

describe('R57-C2 · CLI --verify（[DRIFTED] 标签 + exit 1）与真 manifest', () => {
  it('drifted → exit 1，stdout 有 DRIFTED；--json 带 drifted 数组', async () => {
    const { buildReproSpec } = await load();
    const dir = tmp();
    const file = path.join(dir, 'two.ts');
    writeFileSync(file, twoCatches(true));
    const spec = buildReproSpec({ rule: 'L2Q-empty-catch', file, line: 4, symbol: 'f' }).spec as Spec;
    const mf = path.join(dir, 'manifest.json');
    writeFileSync(mf, JSON.stringify(manifestFor([spec])));
    const r = spawnSync(process.execPath, [cliFile, '--verify', '--manifest', mf], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('DRIFTED');
    const j = spawnSync(process.execPath, [cliFile, '--verify', '--manifest', mf, '--json'], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });
    expect(j.status).toBe(1);
    const out = JSON.parse(j.stdout) as { counts: { fixed: number }; drifted: Array<{ otherLines: number[] }> };
    expect(out.counts.fixed).toBe(1);
    expect(out.drifted[0]?.otherLines).toEqual([9]);
  });

  it('真 manifest：drifted 是数组，stillRed + fixed + error === entries，drifted ⊆ fixed', async () => {
    const { verifyManifest } = await load();
    const manifest = JSON.parse(readFileSync(realManifest, 'utf8')) as { entries: unknown[] };
    const r = verifyManifest(manifest, { root: repoRoot });
    expect(Array.isArray(r.drifted)).toBe(true);
    expect(r.counts.stillRed + r.counts.fixed + r.counts.error).toBe(r.counts.entries);
    expect((r.drifted?.length ?? 0) <= r.counts.fixed).toBe(true);
    expect(r.drifted?.length).toBe(r.entries.filter((e) => e.state === 'drifted').length);
  });
});
