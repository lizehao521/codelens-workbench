/**
 * 判据 · 探针脚本 `docs/review/_r124_dogfood.mjs` 必须与闸契约同步（R126-C1 / 来源 R125-C2）
 *
 * 缺陷背景（轮 125 立项 R125-C1 时另立，未顺手修）：
 *   R125-C1 给 `check-file-size --tighten` 加了硬闸：**必须带 `--reason=`，缺则 [拒绝] + exit 1**。
 *   但探针脚本 `docs/review/_r124_dogfood.mjs` 的 [3] 仍以
 *     run(['--tighten', '--root=' + dir], dir)
 *   调闸 —— 它按**旧契约**（无 `--reason` 也能下调）写的，于是：
 *     - 探针整体 pass 变 false（本轮基线实测：`pass=false`，[3] exit=1）
 *     - 探针的 `--tighten` 读数再也测不到「下调」，而它的**核心安全断言**
 *       （「真实清单字节不变」）被 exit=1 掩盖了 —— 「没改写」是因为「根本没跑成」，
 *       不是因为它被拦住了。这正是 §18.3 那条「status=success ≠ 做成了事」的同类假绿。
 *
 * 判据（四条）：
 *  1. 探针脚本**存在**（docs/review/_r124_dogfood.mjs）；
 *  2. 探针调 `--tighten` 时**必须带 `--reason=`**（正则：`--tighten` 与 `--reason=` 同一处出现）；
 *  3. 探针**退出码 0** 且 stdout 含 `pass=true`（改前实测 `pass=false`）；
 *  4. 探针 [3] 那行读数必须同时给出「夹具被下调=true」与「真实清单字节不变=true」
 *     （两个断言都要在，缺一个就是假绿）。
 *
 * R127-C4（隔离夹具）：③④ 不再跑真实仓库 —— 每个测试自建临时夹具（复制闸 + 根解析库 +
 * 夹具清单），以 `--root=<夹具>` 跑探针，读写都落在夹具内，不再共享 `docs/review/round124-dogfood.txt`
 * 与真实清单条目数（顺序/并发无耦合）。
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PROBE = join(ROOT, 'docs', 'review', '_r124_dogfood.mjs');

/** 每测试自建隔离夹具：闸 + 根解析库 + 夹具清单 + docs/review，探针只读写夹具内。 */
function makeProbeFixture(): string {
  const dir = mkdtempSync(join(tmpdir(), 'codelens-r126-probe-'));
  mkdirSync(join(dir, 'scripts', 'lib'), { recursive: true });
  mkdirSync(join(dir, 'server', 'src'), { recursive: true });
  mkdirSync(join(dir, 'docs', 'review'), { recursive: true });
  cpSync(join(ROOT, 'scripts', 'check-file-size.mjs'), join(dir, 'scripts', 'check-file-size.mjs'));
  cpSync(join(ROOT, 'scripts', 'lib', 'file-size-ratchet.mjs'), join(dir, 'scripts', 'lib', 'file-size-ratchet.mjs'));
  cpSync(join(ROOT, 'scripts', 'lib', 'gate-root.mjs'), join(dir, 'scripts', 'lib', 'gate-root.mjs'));
  writeFileSync(
    join(dir, 'server', 'src', 'big.ts'),
    Array.from({ length: 400 }, (_, i) => `export const v${i} = ${i};`).join('\n') + '\n',
    'utf8',
  );
  writeFileSync(
    join(dir, 'server', 'src', 'mid.ts'),
    Array.from({ length: 350 }, (_, i) => `export const m${i} = ${i};`).join('\n') + '\n',
    'utf8',
  );
  writeFileSync(
    join(dir, 'scripts', 'file-size-baseline.json'),
    JSON.stringify(
      {
        limit: 300,
        entries: [
          { file: 'server/src/big.ts', ceiling: 401 },
          { file: 'server/src/mid.ts', ceiling: 400 },
        ],
      },
      null,
      2,
    ) + '\n',
    'utf8',
  );
  return dir;
}

const runProbe = (root: string, cwd: string) =>
  spawnSync(process.execPath, [PROBE, '--root=' + root], { cwd, encoding: 'utf8', timeout: 120000 });

describe('R126-C1 · 探针脚本必须与闸契约同步（来源 R125-C2）', () => {
  it('① 探针脚本存在', () => {
    expect(existsSync(PROBE)).toBe(true);
  });

  it('② 探针调 --tighten 时必须带 --reason=（同一处调用）', () => {
    const src = readFileSync(PROBE, 'utf8');
    const lines = src.split('\n');
    const tightenLines = lines.filter((l) => l.includes('--tighten') && l.includes('run('));
    expect(tightenLines.length).toBeGreaterThanOrEqual(1);
    for (const l of tightenLines) {
      expect(l).toContain('--reason=');
    }
  });

  it('③ 探针退出码 0 且 pass=true（隔离夹具；改前实测 pass=false / exit 1）', () => {
    const dir = makeProbeFixture();
    try {
      const r = runProbe(dir, dir);
      expect(r.status, `stderr=${(r.stderr ?? '').split('\n').slice(0, 3).join(' | ')}`).toBe(0);
      expect(r.stdout).toContain('pass=true');
      const line3 = r.stdout.split('\n').find((l) => l.startsWith('[3]')) ?? '';
      expect(line3).toContain('夹具被下调=true');
      expect(line3).toContain('真实清单字节不变=true');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('④ 探针 [3] 读数必须同时含「夹具被下调=true」与「真实清单字节不变=true」（隔离夹具）', () => {
    const dir = makeProbeFixture();
    try {
      const r = runProbe(dir, dir);
      const line3 = r.stdout.split('\n').find((l) => l.startsWith('[3]')) ?? '';
      expect(line3).toContain('夹具被下调=true');
      expect(line3).toContain('真实清单字节不变=true');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
