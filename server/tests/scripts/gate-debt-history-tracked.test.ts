/**
 * 轮 105 · R105-C1 判据：gate 债务历史快照必须全部入库（git 跟踪）。
 *
 * 差距（R104-C1 遗留半单 · 账本漂移）：`docs/review/gate-debt-history/` 本地有 6 份快照，
 * 但 `git ls-files` 只认 2 份 —— 12-24 的三份与 12-25 的一份是**未跟踪**文件。
 * `--history` 读的是 `readdirSync`，所以本机读数「6 份 / 首末 Δ 回归 −15」，
 * 而干净检出 / CI 上同样命令只有 2 份（12-26 与 12-28：79→76 回归，趋势只剩一段）。
 * 同一份账本两套读数 = 账本不许事实（§8 账本只记事实）。
 *
 * 本轮判据钉死：
 *   1) 反向探针：untrackedSnapshots 逻辑本身能红（少跟踪一份必报出来，不恒真）；
 *   2) 真仓：`docs/review/gate-debt-history/*.json` 全在被 git 跟踪集合里（untracked = 0）；
 *   3) 口径是 git ls-files（干净检出侧的事实源），不是 readdir（本机侧）——
 *      真仓 tracked 快照数 = 目录内 .json 数，且两者都 ≥ 4（覆盖 12-24 / 12-25 / 12-26 / 12-28）；
 *   4) 入库快照可被 --history 的纯函数消费（buildDebtHistory ok，count = 文件数，trend 非 null）。
 */
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const historyRel = 'docs/review/gate-debt-history';
const historyAbs = path.join(repoRoot, historyRel);
const libFile = path.join(repoRoot, 'scripts', 'review', 'lib', 'gate-debt.mjs');

/** 干净检出侧的事实源：git 跟踪集合（相对仓库根的正斜杠路径）。 */
const trackedUnder = (prefix: string): string[] =>
  execFileSync('git', ['ls-files', prefix], { cwd: repoRoot, encoding: 'utf8' })
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

/** 差集：目录里有、git 不认的快照（= 只在作者本机存在的账本）。 */
const untrackedSnapshots = (dirFiles: string[], tracked: string[]): string[] => {
  const t = new Set(tracked);
  return dirFiles.filter((f) => !t.has(f)).sort();
};

const dirSnapshots = (): string[] =>
  readdirSync(historyAbs)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => `${historyRel}/${f}`);

describe('R105-C1 · 历史快照必须入库（账本不许事实）', () => {
  it('反向探针：untrackedSnapshots 能红（少跟踪一份必报，全跟踪才空）', () => {
    expect(untrackedSnapshots(['h/a.json', 'h/b.json'], ['h/a.json'])).toEqual(['h/b.json']);
    expect(untrackedSnapshots(['h/a.json'], [])).toEqual(['h/a.json']);
    expect(untrackedSnapshots(['h/a.json', 'h/b.json'], ['h/a.json', 'h/b.json'])).toEqual([]);
  });

  it('真仓：目录内 .json 快照全部被 git 跟踪（未跟踪 = 0）', () => {
    const files = dirSnapshots();
    expect(files.length).toBeGreaterThanOrEqual(4);
    expect(untrackedSnapshots(files, trackedUnder(historyRel))).toEqual([]);
  });

  it('口径是 git ls-files：tracked 快照数 = 目录内 .json 数（≥4，含 12-24 / 12-25 / 12-26 / 12-28）', () => {
    const files = dirSnapshots();
    const tracked = trackedUnder(historyRel).filter((f) => f.endsWith('.json'));
    expect(tracked.length).toBe(files.length);
    expect(tracked.length).toBeGreaterThanOrEqual(4);
    for (const day of ['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-28']) {
      expect(tracked.some((f) => f.includes(day)), `缺 ${day} 的快照`).toBe(true);
    }
  });

  it('入库快照可被 --history 纯函数消费：buildDebtHistory ok · count = 文件数 · trend 非 null', async () => {
    const mod = (await import(pathToFileURL(libFile).href)) as {
      buildDebtHistory: (s: unknown) => { ok: boolean; history?: { count: number; trend: unknown } };
    };
    const tracked = trackedUnder(historyRel).filter((f) => f.endsWith('.json'));
    const snaps = tracked.map((f) => JSON.parse(readFileSync(path.join(repoRoot, f), 'utf8')));
    const r = mod.buildDebtHistory(snaps);
    expect(r.ok).toBe(true);
    expect(r.history?.count).toBe(tracked.length);
    expect(r.history?.trend).not.toBeNull();
  });
});
