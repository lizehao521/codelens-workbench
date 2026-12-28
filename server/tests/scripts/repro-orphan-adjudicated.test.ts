/**
 * 轮 109 · R109-C1 判据（承接 backlog 单 R108-C2）：repro 目录孤儿判据逐条裁定销账。
 *
 * 现状（红，轮 108 R108-C1 入库后暴露）：
 *   - `docs/review/repro/` 盘上 20 份 `.repro.mjs`，`manifest.entries = 0`、
 *     `manifest.closed = 5` → **15 份是孤儿**（既不在在册 entries，也不在销账 closed）：
 *     12 份 L2Q-empty-catch 实测 `fixed`（非 drifted）+ 3 份 Q2L-high-cyclomatic 实测
 *     `still-red`（cyclomatic 26 / 16 / 23 @ JudgePanelModal 186 / 368 / 61）。
 *   - 孤儿 = 判据资产在盘上但账本不认：`--verify` 看不见它们（entries=0 → counts 全 0），
 *     gate-debt 台账也不认（那 3 条 file 在 review-baseline 里 base=3 = now=3 → delta 0，
 *     本就不是 regression）→ 同一批复现判据两本账都查无此条（§8 账本只记事实）。
 *
 * 裁定（本单钉死）：
 *   1) 12 份 fixed 孤儿 → 销账（closedIn=R109-C1，留 spec + verifyAt 读数）；
 *   2) 3 份 still-red 孤儿 → 裁定「基线内已知项，非回归」：review-baseline
 *      `Q2L-high-cyclomatic@@JudgePanelModal.tsx = 3`，本轮实测同文件 3 条 → delta 0
 *      → 不进 gate-debt 台账（台账只含 regression），销账但留「为什么不是欠条」的证据；
 *   3) 真仓不变量：盘上 `.repro.mjs` 全部被 entries ∪ closed 认领（孤儿 = 0）；
 *   4) 只读不变量：entries 仍 0（`--verify` 读数不变），manifest.counts 生成快照不改写。
 */
import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const reproRel = 'docs/review/repro';
const reproAbs = path.join(repoRoot, reproRel);
const manifestPath = path.join(reproAbs, 'manifest.json');
const baselinePath = path.join(repoRoot, 'scripts', 'review', 'review-baseline.json');

type Closed = {
  slug: string;
  closedAt?: string;
  closedIn?: string;
  reason?: string;
  verifyAt?: { state: string; counts?: Record<string, number> };
  file?: string;
  spec?: { rule: string; file: string; line: number };
};
type Manifest = {
  entries: unknown[];
  closed: Closed[];
  counts?: Record<string, number>;
  countsAfterClose?: Record<string, number>;
};

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest;
const baseline = JSON.parse(readFileSync(baselinePath, 'utf8')) as {
  byRuleFile: Record<string, Record<string, number>>;
};

/** 纯函数：盘上判据 − （entries ∪ closed） = 孤儿。可被反向探针打红，不恒真。 */
const orphans = (disk: string[], claimed: string[]): string[] => {
  const c = new Set(claimed);
  return disk.filter((f) => !c.has(f)).sort();
};

const diskRepros = (): string[] =>
  readdirSync(reproAbs)
    .filter((f) => f.endsWith('.repro.mjs'))
    .map((f) => `${reproRel}/${f}`)
    .sort();

describe('R109-C1 · repro 孤儿判据逐条裁定销账（承接 R108-C2）', () => {
  it('反向探针：orphans 能红（少认领 1 份必报出，全认领才空）', () => {
    expect(orphans(['r/a.repro.mjs', 'r/b.repro.mjs'], ['r/a.repro.mjs'])).toEqual(['r/b.repro.mjs']);
    expect(orphans(['r/a.repro.mjs'], [])).toEqual(['r/a.repro.mjs']);
    expect(orphans(['r/a.repro.mjs'], ['r/a.repro.mjs'])).toEqual([]);
  });

  it('① 真仓：盘上 20 份 .repro.mjs 全部被 entries ∪ closed 认领（孤儿 = 0）', () => {
    const claimed = [
      ...manifest.entries.map((e) => (e as { file?: string }).file ?? ''),
      ...manifest.closed.map((c) => c.file ?? ''),
    ].filter(Boolean);
    const disk = diskRepros();
    expect(disk.length).toBe(20);
    expect(orphans(disk, claimed)).toEqual([]);
  });

  it('② 销账留痕分两组：R107-C1 5 条（有据静默）+ R109-C1 15 条（12 fixed + 3 基线内已知）', () => {
    const r107 = manifest.closed.filter((c) => c.closedIn === 'R107-C1');
    const r109 = manifest.closed.filter((c) => c.closedIn === 'R109-C1');
    expect(r107.length).toBe(5);
    expect(manifest.closed.length).toBe(20);
    expect(r109.length).toBe(15);
    for (const c of r109) {
      expect(typeof c.slug).toBe('string');
      expect(c.closedAt, `${c.slug} 缺 closedAt`).toBeTruthy();
      expect(String(c.reason ?? ''), `${c.slug} 缺销账理由`).toContain('R109-C1');
      expect(c.spec, `${c.slug} 缺 spec（不可追溯）`).toBeTruthy();
      expect(c.verifyAt?.state, `${c.slug} 缺 verifyAt.state`).toBeTruthy();
    }
    const fixed = r109.filter((c) => c.verifyAt?.state === 'fixed');
    const stillRed = r109.filter((c) => c.verifyAt?.state === 'still-red');
    expect(fixed.length).toBe(12);
    expect(stillRed.length).toBe(3);
  });

  it('③ 3 条 still-red 裁定有据：review-baseline 同键 = 3，实测同文件 3 条 → delta 0（非回归，不进台账）', () => {
    const r109red = manifest.closed.filter((c) => c.closedIn === 'R109-C1' && c.verifyAt?.state === 'still-red');
    expect(r109red.length).toBe(3);
    const keys = new Set(r109red.map((c) => `${c.spec!.rule}@@${c.spec!.file}`));
    expect([...keys]).toEqual(['Q2L-high-cyclomatic@@client/src/components/kernel/JudgePanelModal.tsx']);
    const base = baseline.byRuleFile['Q2L-high-cyclomatic']?.['client/src/components/kernel/JudgePanelModal.tsx'];
    expect(base, '基线里该键不存在 → 这 3 条会构成回归，必须进台账，不能按本裁定销账').toBe(3);
    // now = 同键的 still-red 条数（3）→ delta = now − base = 0
    expect(r109red.length - base).toBe(0);
    for (const c of r109red) {
      expect(String(c.reason ?? ''), `${c.slug} 理由未写清「基线内/非回归」`).toContain('基线');
      expect(String(c.reason ?? '')).toContain('非回归');
    }
  });

  it('④ 只读不变量：entries 仍 0 / 生成快照 counts 未改写 / --verify 读数不变（exit 0，counts 全 0）', () => {
    expect(manifest.entries).toEqual([]);
    expect(manifest.counts?.selected).toBe(5);
    expect(manifest.counts?.notRun).toBe(5);
    expect(manifest.countsAfterClose).toEqual({ entries: 0, stillRed: 0, fixed: 0, error: 0 });
    const r = spawnSync(process.execPath, [path.join(repoRoot, 'scripts', 'review', 'repro-test.mjs'), '--verify', '--json'], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout) as { counts: Record<string, number> };
    expect(out.counts).toEqual({ entries: 0, stillRed: 0, fixed: 0, error: 0 });
  });

  it('⑤ 销账判据仍在库内（tracked）—— 销账不是删文件，证据链不断', () => {
    const tracked = new Set(
      execFileSync('git', ['ls-files', reproRel], { cwd: repoRoot, encoding: 'utf8' })
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
    );
    for (const c of manifest.closed) {
      expect(tracked.has(String(c.file)), `closed 判据未跟踪：${c.file}`).toBe(true);
    }
  });
});
