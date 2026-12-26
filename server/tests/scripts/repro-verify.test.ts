/**
 * 轮 56 · R56-C1 判据：复现判据复检（`repro-test.mjs --verify` · 差距 4 回看）。
 *
 * 差距回看（R55-C1 落地 finding → 复现判据后）：manifest 的 state 是**生成时刻**
 * 的一次性快照 —— 没有复检入口。下一轮想问「上一轮 12 条 RED 现在怎么样了」，
 * 只能重跑全量 cross-review（664 文件 / 1.3 MB 报告）或手工逐条跑。缺「校验环节」。
 *
 * 本轮判据钉死：
 *   1) verifyManifest 纯函数：读 manifest → 逐条重跑 → counts{entries,stillRed,fixed,error}；
 *   2) 先红后绿语义：finding 还在 → still-red；修好 → fixed（ok=false，不自动销账）；
 *   3) spec 坏了 / 未知规则 → error（不冒充 still-red）；
 *   4) CLI `--verify`：全仍红 exit 0 / 有 fixed exit 1 / manifest 缺 exit 2；--json 机读；
 *   5) 只读：复检不改 manifest、不写文件；
 *   6) 接线：根 package.json 的 review:repro:verify。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const libFile = path.join(repoRoot, 'scripts', 'review', 'lib', 'repro-spec.mjs');
const cliFile = path.join(repoRoot, 'scripts', 'review', 'repro-test.mjs');
const realManifest = path.join(repoRoot, 'docs', 'review', 'repro', 'manifest.json');

type Spec = {
  schema: string;
  rule: string;
  file: string;
  line: number;
  symbol?: string;
  kind: string;
  metric?: { name: string; thresholdKey: string; threshold: number; op: string };
};
type VEntry = { slug: string; state: string; detail: string };
type VResult = {
  ok: boolean;
  counts: { entries: number; stillRed: number; fixed: number; error: number };
  entries: VEntry[];
  problems?: string[];
};
type Mod = { verifyManifest: (m: unknown, opts?: { root?: string }) => VResult };

const load = async (): Promise<Mod> => (await import(pathToFileURL(libFile).href)) as Mod;
const tmp = (): string => mkdtempSync(path.join(tmpdir(), 'codelens-verify-'));

/** 圈复杂度 17（≥ 16）的夹具：先 RED。 */
const fatSource = (name: string): string => {
  const body = Array.from({ length: 16 }, (_, i) => `  if (x === ${i}) return ${i};`).join('\n');
  return `export function ${name}(x: number): number {\n${body}\n  return -1;\n}\n`;
};
const slimSource = (name: string): string => `export function ${name}(x: number): number {\n  return x + 1;\n}\n`;

const specFor = (file: string): Spec => ({
  schema: 'codelens-repro/v1',
  rule: 'Q2L-high-cyclomatic',
  file,
  line: 1,
  symbol: 'fat',
  kind: 'metric',
  metric: { name: 'cyclomatic', thresholdKey: 'HIGH_CYCLOMATIC', threshold: 16, op: '<' },
});

const manifestFor = (specs: Spec[]): { schema: string; entries: Array<{ slug: string; spec?: Spec }> } => ({
  schema: 'codelens-repro-manifest/v1',
  entries: specs.map((spec, i) => ({ slug: `s${i}`, spec })),
});

describe('R56-C1 · verifyManifest（纯函数 · 只读复检）', () => {
  it('finding 还在 → still-red（与生成时一致，ok=true）', async () => {
    const { verifyManifest } = await load();
    const file = path.join(tmp(), 'fat.ts');
    writeFileSync(file, fatSource('fat'));
    const r = verifyManifest(manifestFor([specFor(file)]), { root: repoRoot });
    expect(r.counts).toEqual({ entries: 1, stillRed: 1, fixed: 0, error: 0 });
    expect(r.ok).toBe(true);
    expect(r.entries[0]?.state).toBe('still-red');
  });

  it('修好了 → fixed（ok=false：不自动销账，需人工确认）', async () => {
    const { verifyManifest } = await load();
    const file = path.join(tmp(), 'fat.ts');
    writeFileSync(file, fatSource('fat'));
    writeFileSync(file, slimSource('fat'));
    const r = verifyManifest(manifestFor([specFor(file)]), { root: repoRoot });
    expect(r.counts.fixed).toBe(1);
    expect(r.counts.stillRed).toBe(0);
    expect(r.ok).toBe(false);
    expect(r.entries[0]?.state).toBe('fixed');
  });

  it('spec 坏了 / 未知规则 → error（不冒充 still-red）；manifest 结构不对 → problems', async () => {
    const { verifyManifest } = await load();
    const file = path.join(tmp(), 'fat.ts');
    writeFileSync(file, fatSource('fat'));
    const bad = { schema: 'codelens-repro-manifest/v1', entries: [{ slug: 'a' }, { slug: 'b', spec: { ...specFor(file), rule: 'NOPE-rule', kind: 'rule-hit' } }] };
    const r = verifyManifest(bad, { root: repoRoot });
    expect(r.counts.error).toBe(2);
    expect(r.counts.stillRed).toBe(0);
    expect(r.ok).toBe(false);
    const noEntries = verifyManifest({ schema: 'x' }, { root: repoRoot });
    expect(noEntries.ok).toBe(false);
    expect(noEntries.problems?.length ?? 0).toBeGreaterThan(0);
  });

  it('同一份 manifest 双跑：先 still-red，修好后 fixed（先红后绿）', async () => {
    const { verifyManifest } = await load();
    const file = path.join(tmp(), 'fat.ts');
    writeFileSync(file, fatSource('fat'));
    const m = manifestFor([specFor(file)]);
    expect(verifyManifest(m, { root: repoRoot }).counts.stillRed).toBe(1);
    writeFileSync(file, slimSource('fat'));
    expect(verifyManifest(m, { root: repoRoot }).counts.fixed).toBe(1);
  });
});

describe('R56-C1 · CLI --verify（只读 · 退出码口径）', () => {
  it('全仍红 → exit 0，--json 机读输出', async () => {
    const dir = tmp();
    const file = path.join(dir, 'fat.ts');
    writeFileSync(file, fatSource('fat'));
    const mf = path.join(dir, 'manifest.json');
    writeFileSync(mf, JSON.stringify(manifestFor([specFor(file)])));
    const r = spawnSync(process.execPath, [cliFile, '--verify', '--manifest', mf, '--json'], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 60_000,
      env: { ...process.env, CODELENS_REPO_ROOT: repoRoot },
    });
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout) as { schema: string; counts: { stillRed: number } };
    expect(out.schema).toBe('codelens-repro-verify/v1');
    expect(out.counts.stillRed).toBe(1);
  });

  it('有 fixed → exit 1（有变化不静默）；manifest 缺失 → exit 2', async () => {
    const dir = tmp();
    const file = path.join(dir, 'fat.ts');
    writeFileSync(file, slimSource('fat'));
    const mf = path.join(dir, 'manifest.json');
    writeFileSync(mf, JSON.stringify(manifestFor([specFor(file)])));
    const r = spawnSync(process.execPath, [cliFile, '--verify', '--manifest', mf], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('FIXED');
    const missing = spawnSync(process.execPath, [cliFile, '--verify', '--manifest', path.join(dir, 'nope.json')], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(missing.status).toBe(2);
  });

  it('只读：复检不改 manifest、不新增文件', async () => {
    const dir = tmp();
    const file = path.join(dir, 'fat.ts');
    writeFileSync(file, fatSource('fat'));
    const mf = path.join(dir, 'manifest.json');
    writeFileSync(mf, JSON.stringify(manifestFor([specFor(file)])));
    const before = readFileSync(mf, 'utf8');
    const filesBefore = readdirSync(dir).sort().join('|');
    const r = spawnSync(process.execPath, [cliFile, '--verify', '--manifest', mf], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(r.status, r.stderr).toBe(0);
    expect(readFileSync(mf, 'utf8')).toBe(before);
    expect(readdirSync(dir).sort().join('|')).toBe(filesBefore);
  });

  it('接线：根 package.json 注册 review:repro:verify；真 manifest 可复检（entries 全覆盖）', async () => {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
    expect(pkg.scripts?.['review:repro:verify']).toContain('scripts/review/repro-test.mjs');
    const { verifyManifest } = await load();
    const manifest = JSON.parse(readFileSync(realManifest, 'utf8')) as { entries: unknown[] };
    const r = verifyManifest(manifest, { root: repoRoot });
    expect(r.counts.entries).toBe(manifest.entries.length);
    expect(r.counts.stillRed + r.counts.fixed + r.counts.error).toBe(manifest.entries.length);
  });
});
