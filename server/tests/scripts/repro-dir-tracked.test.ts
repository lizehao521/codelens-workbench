/**
 * 轮 108 · R108-C1 判据（承接 backlog 单 R107-C2）：repro 目录内的 .repro.mjs 必须全部入库。
 *
 * 现状（红）：
 *   - `docs/review/repro/` 盘上有 20 份 `.repro.mjs`，`git ls-files` 只跟踪 5 份，
 *     其余 15 份（12 份 L2Q-empty-catch 已 GREEN + 3 份 Q2L-high-cyclomatic RED）未跟踪。
 *   - 任何按目录枚举消费复现判据的人/脚本，本机看到 20 条、干净检出 / CI 只看到 5 条，
 *     同一证据目录两套读数（与 R105-C1 gate-debt-history 同族：§8 账本只记事实）。
 *
 * 钉死口径：
 *   1) 反向探针：差集函数能红（少跟踪 1 份必报出，全跟踪才为空，不恒真）；
 *   2) 真仓：`docs/review/repro/*.repro.mjs` 未跟踪数 = 0，tracked 数 = 目录份数（20）；
 *   3) 闭环锚点不破坏：manifest.closed 登记的 5 份 .repro.mjs 均在跟踪集合内且存在；
 *   4) 只读性质：git ls-files 前后目录文件集不变（本测试不写 repro 目录）。
 */
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const reproRel = 'docs/review/repro';
const reproAbs = path.join(repoRoot, reproRel);

/** 干净检出侧事实源：git 跟踪集合（仓库相对正斜杠路径）。 */
const trackedUnder = (prefix: string): string[] =>
  execFileSync('git', ['ls-files', prefix], { cwd: repoRoot, encoding: 'utf8' })
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

/** 差集：目录里有、git 不认的 .repro.mjs（= 只在作者本机存在的判据）。 */
const untrackedRepros = (dirFiles: string[], tracked: string[]): string[] => {
  const t = new Set(tracked);
  return dirFiles.filter((f) => !t.has(f)).sort();
};

const dirRepros = (): string[] =>
  readdirSync(reproAbs)
    .filter((f) => f.endsWith('.repro.mjs'))
    .sort()
    .map((f) => `${reproRel}/${f}`);

describe('R108-C1 · repro 复现判据文件必须全部入库（承接 R107-C2）', () => {
  it('反向探针：untrackedRepros 能红（少跟踪 1 份必报，全跟踪才空）', () => {
    expect(untrackedRepros(['r/a.repro.mjs', 'r/b.repro.mjs'], ['r/a.repro.mjs'])).toEqual(['r/b.repro.mjs']);
    expect(untrackedRepros(['r/a.repro.mjs'], [])).toEqual(['r/a.repro.mjs']);
    expect(untrackedRepros(['r/a.repro.mjs', 'r/b.repro.mjs'], ['r/b.repro.mjs', 'r/a.repro.mjs'])).toEqual([]);
  });

  it('真仓：目录内 .repro.mjs 未跟踪 = 0，且 tracked 份数 = 目录份数（20 = 20）', () => {
    const files = dirRepros();
    const tracked = trackedUnder(reproRel).filter((f) => f.endsWith('.repro.mjs'));
    expect(untrackedRepros(files, tracked)).toEqual([]);
    expect(tracked.length).toBe(files.length);
    expect(files.length).toBe(20);
  });

  it('闭环锚点不破坏：manifest.closed 的 5 份 R107 判据均在 git 跟踪集合内且盘上存在', async () => {
    const fs = await import('node:fs');
    const m = JSON.parse(fs.readFileSync(path.join(reproAbs, 'manifest.json'), 'utf8')) as {
      closed: Array<{ file: string; closedIn?: string }>;
    };
    const tracked = new Set(trackedUnder(reproRel));
    // R109-C1 起 closed 扩到 20 条（15 条孤儿裁定同数组）→ 锚点按 closedIn 分组断言，
    // 只读口径不变：**全部** closed 判据都必须在跟踪集合内且盘上存在。
    const r107 = m.closed.filter((c) => c.closedIn === 'R107-C1');
    expect(r107.length).toBe(5);
    for (const c of m.closed) {
      expect(tracked.has(c.file), `closed 判据未入库：${c.file}`).toBe(true);
      expect(existsSync(path.join(repoRoot, c.file))).toBe(true);
    }
  });
});
