/**
 * 判据 · 闸脚本的根解析必须尊重 `--root=`（R124-C1 / 来源 R120-C2）
 *
 * 缺陷背景（轮 120 实测踩坑）：
 *   `scripts/reanchor-baseline.mjs` 的 `REPO_ROOT` 是「按脚本位置算」的常量，
 *   不读 cwd、不读 `--root=`。验用时把夹具建在临时目录里，却只读到了**真实**
 *   `.self-upgrade/baseline.json`，`--apply` 就会误写真实 baseline。
 *   R121-C1 已把 `reanchor-baseline.mjs` 改成 `resolveRoot`（`--root=` > cwd > REPO_ROOT）。
 *
 * 本轮发现的**残留面**（同一死法的第二处）：
 *   `scripts/check-file-size.mjs` 的 `ROOT` 来自 `rootFromHere(import.meta.url)`，
 *   即「按脚本位置算」，**完全忽略 `--root=`**；而它有 `--tighten` 这条会写盘的出口
 *   （`writeFileSync(BASELINE, ...)`）。于是：
 *     node scripts/check-file-size.mjs --tighten --root=<夹具目录>
 *   仍会读/写**真实** `scripts/file-size-baseline.json` —— 与 R120-C2 完全同一个死法：
 *   「闸的尺子被改到真实仓库上，而验用者以为自己在夹具里」。
 *
 * 口径（七条）：
 *  1. `--root=<夹具>` 时，闸读的是夹具的清单（读数里出现夹具特有的条数）；
 *  2. `--tighten` 写的是夹具的清单，**真实清单字节不变**（核心安全断言）；
 *  3. `--tighten` 后夹具清单确实被改写（证明「不写真实」不是因为「根本没写」）；
 *  4. 不传 `--root=` 时行为不变（向后兼容，仍然默认按脚本位置算根）；
 *  5. 反向探针 A：根解析函数对 `--root=` 必须优先于 cwd / 脚本位置；
 *  6. 反向探针 B：`--root=` 指向不存在的目录时必须**拒绝**（UNEXEC），不得回落真实根；
 *  7. 闸脚本源码里必须存在 `--root` 的解析（缺闸即补闸的机器可查出口）。
 *
 * R127-C4（隔离夹具）：④ 不再读真实仓库（旧断言硬编码「存量豁免 97 件」= 与全局清单状态耦合）。
 * 改为在夹具里复制一份闸（scripts/check-file-size.mjs + lib/），cwd=夹具/server 不传 --root=，
 * 证明根回落到**脚本位置**且读的是夹具清单（2 条）。
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const GATE = join(ROOT, 'scripts', 'check-file-size.mjs');
const REAL_BASELINE = join(ROOT, 'scripts', 'file-size-baseline.json');

/** 在临时目录里造一棵「假仓库」：只有 scripts/ 下的一件超大文件 + 一份棘轮清单。 */
function makeFixture(): string {
  const dir = mkdtempSync(join(tmpdir(), 'codelens-r124-root-'));
  mkdirSync(join(dir, 'scripts'), { recursive: true });
  mkdirSync(join(dir, 'server', 'src'), { recursive: true });
  // 一件 400 行的「存量超限」文件：清单里 ceiling=401（= 实测物理行数），不越线。
  const big = Array.from({ length: 400 }, (_, i) => `export const v${i} = ${i};`).join('\n') + '\n';
  writeFileSync(join(dir, 'server', 'src', 'big.ts'), big, 'utf8');
  // 一件 350 行的文件：清单里 ceiling=400 → 实测行数 < 400，`--tighten` 会把它下调到实测值。
  const mid = Array.from({ length: 350 }, (_, i) => `export const m${i} = ${i};`).join('\n') + '\n';
  writeFileSync(join(dir, 'server', 'src', 'mid.ts'), mid, 'utf8');
  writeFileSync(
    join(dir, 'scripts', 'file-size-baseline.json'),
    `${JSON.stringify(
      {
        limit: 300,
        entries: [
          { file: 'server/src/big.ts', ceiling: 401 },
          { file: 'server/src/mid.ts', ceiling: 400 },
        ],
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  return dir;
}

/** 把闸本体 + 根解析库复制进夹具：用于验证「不传 --root= 时按脚本位置算根」且全程隔离在夹具内。 */
function copyGateInto(dir: string): void {
  mkdirSync(join(dir, 'scripts', 'lib'), { recursive: true });
  cpSync(join(ROOT, 'scripts', 'check-file-size.mjs'), join(dir, 'scripts', 'check-file-size.mjs'));
  cpSync(join(ROOT, 'scripts', 'lib', 'file-size-ratchet.mjs'), join(dir, 'scripts', 'lib', 'file-size-ratchet.mjs'));
  cpSync(join(ROOT, 'scripts', 'lib', 'gate-root.mjs'), join(dir, 'scripts', 'lib', 'gate-root.mjs'));
}

const runGate = (args: string[], cwd: string) =>
  spawnSync(process.execPath, [GATE, ...args], { cwd, encoding: 'utf8', timeout: 120000 });

describe('R124-C1 · 闸脚本的根解析必须尊重 --root=（R120-C2 残留面）', () => {
  it('① --root=<夹具> 时闸读的是夹具清单（不是真实仓库）', () => {
    const dir = makeFixture();
    try {
      const r = runGate(['--root=' + dir], dir);
      // 夹具清单 2 条；真实清单 97 条。读数里必须出现 2。
      expect(r.stdout).toContain('存量豁免 2 件');
      expect(r.stdout).not.toContain('存量豁免 97 件');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('② --tighten --reason= --root=<夹具> 写的是夹具清单，真实清单字节不变', () => {
    const realBefore = readFileSync(REAL_BASELINE, 'utf8');
    const dir = makeFixture();
    try {
      // R125-C1：`--tighten` 现在必须带 `--reason=`（改尺子要留痕），迁移点只加参数、断言不变。
      const r = runGate(['--tighten', '--reason=R124 迁移：夹具根解析回归', '--root=' + dir], dir);
      expect(r.status).toBe(0);
      const realAfter = readFileSync(REAL_BASELINE, 'utf8');
      expect(realAfter).toBe(realBefore);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('③ --tighten --reason= 确实改写了夹具清单（防「不写真实」是因为「根本没写」）', () => {
    const dir = makeFixture();
    try {
      const before = JSON.parse(readFileSync(join(dir, 'scripts', 'file-size-baseline.json'), 'utf8'));
      // R125-C1 迁移：同上，只补 `--reason=`。
      const r = runGate(['--tighten', '--reason=R124 迁移：夹具夹具下调核验', '--root=' + dir], dir);
      expect(r.status).toBe(0);
      const after = JSON.parse(readFileSync(join(dir, 'scripts', 'file-size-baseline.json'), 'utf8'));
      const mid = after.entries.find((e: { file: string }) => e.file === 'server/src/mid.ts');
      // 物理行口径（按 \n 切分，含末尾换行产生的空串）→ 351 行。
      // 不硬编码 350：断言「上限被下调到了实测行数」，而不是「等于我数出来的那个数」。
      const measured = readFileSync(join(dir, 'server', 'src', 'mid.ts'), 'utf8').split('\n').length;
      expect(before.entries.find((e: { file: string }) => e.file === 'server/src/mid.ts').ceiling).toBe(400);
      expect(mid.ceiling).toBe(measured);
      expect(mid.ceiling).toBeLessThan(400);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('④ 不传 --root= 时仍按脚本位置算根（隔离夹具：cwd=夹具/server 仍读夹具清单 2 条）', () => {
    const dir = makeFixture();
    copyGateInto(dir);
    try {
      const r = spawnSync(process.execPath, [join(dir, 'scripts', 'check-file-size.mjs')], {
        cwd: join(dir, 'server'),
        encoding: 'utf8',
        timeout: 120000,
      });
      expect(r.status).toBe(0);
      expect(r.stdout).toContain('存量豁免 2 件');
      expect(r.stdout).toContain('来源：here');
      expect(r.stdout).not.toContain('存量豁免 97 件');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('⑤ 反向探针：--root= 指向不存在的目录必须拒绝（UNEXEC），不得回落真实根', () => {
    const dir = makeFixture();
    try {
      const missing = join(dir, 'no-such-dir');
      const r = runGate(['--root=' + missing], dir);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('UNEXEC');
      // 判别力断言（M2 变异体就死在这条）：不得回落去读真实清单。
      // 只断言「exit 2」是不够的——「清单不可得」也会 exit 2，两种原因长得一样。
      expect(r.stdout).not.toContain('存量豁免 97 件');
      expect(r.stderr).toContain('拒绝回落真实仓库');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('⑥ 闸脚本源码里存在 --root 的解析（机器可查出口）', () => {
    const src = readFileSync(GATE, 'utf8');
    expect(src).toContain('--root');
    expect(src).toContain('resolveGateRoot');
    expect(existsSync(GATE)).toBe(true);
  });
});
