/**
 * 轮 106 · R106-C1 判据：复现判据口径 ↔ R101-C1「有据静默」对齐（假红清除）。
 *
 * 诊断（轮 106 实测）：
 *   - R101-C1 给 `L2Q-empty-catch` 加了「空 catch 体写明理由（非空注释）→ 放行」口径：
 *     rule.check 命中项带 `silenced: true`，`cross-review.mjs` 把 `silenced === true`
 *     的命中从 `findings`（active）里摘出去（`docs/review/gate-debt.json` 里 L2Q-empty-catch
 *     已 0 条）。
 *   - 但 `scripts/review/lib/repro-spec.mjs` 的 `runReproSpec` 仍只看 `rule.check` 的原始
 *     命中，不看 `silenced` → `docs/review/repro/manifest.json` 的 5 条 L2Q-empty-catch
 *     复现判据**永久红**：`node scripts/review/repro-test.mjs --verify` 实测
 *     `stillRed 5 / fixed 0`（exit 0 = 「复现成立」），而同一屏上 `cross-review` 对这 3 个
 *     文件只报 2 条别的规则（L2Q-await-in-loop / L2Q-promise-catch-swallow）。
 *   → 同一口径两本账给出相反读数：判据塔侧已放行，复现侧永不转绿（假红 · 判据空转）。
 *
 * 本轮判据钉死：
 *   1) 有据静默（silenced）的命中 → runReproSpec 判「复现不成立」（ok=true），detail 写明有据静默；
 *   2) 负例（反作弊）：无据空 catch 仍 ok=false（红线不许被这刀抹平）；
 *   3) otherLines 只算 active 命中：有据静默行 + 同文件另有真命中 → ok=true 但 otherLines 非空
 *      → verifyManifest 判 drifted（不销账）；两处都有据 → fixed；
 *   4) verifyManifest：真 manifest 的 5 条静默判据由 still-red 变 fixed（离开假红），CLI --verify
 *      由 exit 0 变 exit 1（有变化需人工确认销账，不自动销账口径不变）；
 *   5) 真数据自洽：真 manifest `--verify --json` → stillRed 0 / error 0 / fixed === entries。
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

type Spec = { schema: string; rule: string; file: string; line: number; symbol?: string; kind: string };
type RunResult = { ok: boolean; kind: string; detail: string; otherLines?: number[] };
type VResult = {
  ok: boolean;
  counts: { entries: number; stillRed: number; fixed: number; error: number };
  entries: Array<{ slug: string; state: string; detail: string }>;
  drifted?: Array<{ otherLines: number[] }>;
};
type Mod = {
  buildReproSpec: (f: { rule: string; file: string; line: number; symbol?: string }) => { ok: boolean; spec?: Spec };
  runReproSpec: (s: Spec, o?: { root?: string }) => RunResult;
  verifyManifest: (m: unknown, o?: { root?: string }) => VResult;
};

const load = async (): Promise<Mod> => (await import(pathToFileURL(libFile).href)) as Mod;
const tmp = (): string => mkdtempSync(path.join(tmpdir(), 'codelens-silenced-'));

/** silenced=true：两处空 catch 都写明理由；silenced=false：都不写；mixed：第一处有据、第二处无据。 */
const twoCatches = (mode: 'silenced' | 'bare' | 'mixed'): string =>
  [
    'export function f(): number {',
    '  try {',
    '    return 1;',
    '  } catch {',
    mode === 'silenced' || mode === 'mixed' ? '    /* 流已关闭，忽略 */' : '',
    '  }',
    '  try {',
    '    return 2;',
    '  } catch {',
    mode === 'silenced' ? '    /* 同上：连接已释放 */' : '',
    '  }',
    '  return 0;',
    '}',
  ].join('\n') + '\n';

const specAt = (file: string, line: number): Spec => ({
  schema: 'codelens-repro/v1',
  rule: 'L2Q-empty-catch',
  file,
  line,
  symbol: 'f',
  kind: 'rule-hit',
});
const manifestFor = (specs: Spec[]): unknown => ({
  schema: 'codelens-repro-manifest/v1',
  entries: specs.map((spec, i) => ({ slug: `s${i}`, spec })),
});

describe('R106-C1 · runReproSpec 尊重 R101-C1 有据静默口径', () => {
  it('① 有据静默的空 catch → 复现不成立（ok=true），detail 写明有据静默', async () => {
    const { runReproSpec } = await load();
    const file = path.join(tmp(), 'silenced.ts');
    writeFileSync(file, twoCatches('silenced'));
    const r = runReproSpec(specAt(file, 4), { root: repoRoot });
    expect(r.ok).toBe(true);
    expect(r.detail).toContain('有据');
    expect(r.otherLines).toEqual([]);
  });

  it('② 负例：无据空 catch 仍 RED（红线不被抹平）', async () => {
    const { runReproSpec } = await load();
    const file = path.join(tmp(), 'bare.ts');
    writeFileSync(file, twoCatches('bare'));
    const r = runReproSpec(specAt(file, 4), { root: repoRoot });
    expect(r.ok).toBe(false);
    expect(r.otherLines).toEqual([9]);
  });

  it('③ mixed：该行有据静默 → ok=true，但 otherLines 只列 active 命中（同文件另有真红）→ drifted', async () => {
    const { runReproSpec, verifyManifest } = await load();
    const file = path.join(tmp(), 'mixed.ts');
    writeFileSync(file, twoCatches('mixed'));
    const r = runReproSpec(specAt(file, 4), { root: repoRoot });
    expect(r.ok).toBe(true);
    expect(r.otherLines).toEqual([9]);
    const v = verifyManifest(manifestFor([specAt(file, 4)]), { root: repoRoot });
    expect(v.entries[0]?.state).toBe('drifted');
    expect(v.counts).toEqual({ entries: 1, stillRed: 0, fixed: 1, error: 0 });
    expect(v.ok).toBe(false);
  });

  it('④ verifyManifest：两处都有据 → fixed（离开假红）；无据 → 仍 still-red', async () => {
    const { verifyManifest } = await load();
    const silencedFile = path.join(tmp(), 'silenced.ts');
    writeFileSync(silencedFile, twoCatches('silenced'));
    const fixed = verifyManifest(manifestFor([specAt(silencedFile, 4)]), { root: repoRoot });
    expect(fixed.counts).toEqual({ entries: 1, stillRed: 0, fixed: 1, error: 0 });
    expect(fixed.entries[0]?.state).toBe('fixed');
    const bareFile = path.join(tmp(), 'bare.ts');
    writeFileSync(bareFile, twoCatches('bare'));
    const red = verifyManifest(manifestFor([specAt(bareFile, 4)]), { root: repoRoot });
    expect(red.counts).toEqual({ entries: 1, stillRed: 1, fixed: 0, error: 0 });
    expect(red.ok).toBe(true);
  });
});

describe('R106-C1 · 真 manifest 离开假红（CLI --verify 读数变化）', () => {
  it('⑤ 真 manifest `--verify --json`：stillRed 0 / error 0 / fixed === entries（口径不变，在册数随 R107-C1 销账归零）', async () => {
    const { verifyManifest } = await load();
    const manifest = JSON.parse(readFileSync(realManifest, 'utf8')) as { entries: unknown[] };
    const v = verifyManifest(manifest, { root: repoRoot });
    expect(v.counts.error).toBe(0);
    expect(v.counts.stillRed).toBe(0);
    expect(v.counts.fixed).toBe(manifest.entries.length);
    const r = spawnSync(process.execPath, [cliFile, '--verify', '--json'], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 60_000,
    });
    const out = JSON.parse(r.stdout) as { counts: { stillRed: number; fixed: number; entries: number; error: number } };
    expect(out.counts.error).toBe(0);
    expect(out.counts.stillRed).toBe(0);
    expect(out.counts.fixed).toBe(out.counts.entries);
    // R107-C1（销账）：5 条 fixed 经人工确认后从 entries 摘出 → entries 0 → exit 0（闭环归零）。
    // 口径不变：有 fixed 才 exit 1；这里 entries 已 0，故 exit 0；若仍有待确认 fixed 则必为 1。
    expect(r.status).toBe(out.counts.entries === 0 ? 0 : 1);
  });
});
