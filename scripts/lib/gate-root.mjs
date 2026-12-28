/**
 * 闸的根目录解析（R9 ①-3 / W1 结构面：把 13 个 check 脚本里重复的
 * `resolve(dirname(fileURLToPath(import.meta.url)), '..')` 样板收成一处）。
 *
 * 为什么值得抽：样板本身没错，但每个脚本各写一遍意味着
 *   1. 想加 `--root=` 覆盖时要改 13 处（check-defects / check-doc-refs 等已经各写各的）；
 *   2. 有人写成 `resolve(dirname(...))` 少一层 `..`，闸会去扫 `scripts/` 自己，静默扫错盘；
 *   3. 每处样板都带两行 import，13 个脚本共 24 处 `fileURLToPath` 噪音。
 *
 * 语义保持与原来**逐字符等价**：`resolve(dirname(fileURLToPath(url)), '..')`。
 * 本函数不读环境、不看 cwd、不缓存——纯函数，行为可被脚本侧逐一对照。
 */
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * @param {string} url  调用方传 `import.meta.url`
 * @param {number} up   向上跳几层（默认 1：脚本在 `<root>/scripts/xxx.mjs`）
 * @returns {string} 绝对路径形式的仓库根
 */
export function rootFromHere(url, up = 1) {
  let dir = dirname(fileURLToPath(url));
  for (let i = 0; i < up; i += 1) dir = resolve(dir, '..');
  return resolve(dir);
}

/**
 * 闸的根目录解析（R124-C1 / 来源 R120-C2）：`--root=` > cwd（cwd 是仓库根时）> 脚本位置。
 *
 * 为什么不能纯用「脚本位置」：轮 120 实测踩坑——验用时把夹具建在临时目录里，
 * 闸却按脚本位置读到了**真实**仓库的清单，`--tighten` 于是改写了真实的
 * `scripts/file-size-baseline.json`（实测：33 条 ceiling 被下调）。
 * 不纯用 cwd：CI 多在 server/ 下跑，cwd 不是仓库根。
 *
 * 语义：显式 `--root=` 优先；没给时，若 cwd 是仓库根（有 server/ 或 scripts/）就用 cwd；
 * 否则回落脚本位置。**`--root=` 指向不存在的目录必须拒绝**（不回落），
 * 否则「我以为在夹具里」的验用会静默打真实尺子——这正是 R120-C2 的死法。
 *
 * @param {string[]} argv  进程参数
 * @param {string} url     调用方传 `import.meta.url`
 * @param {number} up      向上跳几层（默认 1）
 * @returns {{ root: string, source: 'explicit' | 'cwd' | 'here', rejected?: string }}
 */
export function resolveGateRoot(argv, url, up = 1) {
  const explicit = argv.find((a) => a.startsWith('--root='));
  if (explicit) {
    const raw = explicit.slice('--root='.length).trim();
    if (!raw) return { root: rootFromHere(url, up), source: 'here', rejected: '--root= 的值为空' };
    const abs = resolve(raw);
    if (!existsSync(abs)) {
      return { root: rootFromHere(url, up), source: 'here', rejected: `--root= 指向的目录不存在：${abs}` };
    }
    return { root: abs, source: 'explicit' };
  }
  const cwd = process.cwd();
  if (existsSync(join(cwd, 'server')) || existsSync(join(cwd, 'scripts'))) {
    return { root: resolve(cwd), source: 'cwd' };
  }
  return { root: rootFromHere(url, up), source: 'here' };
}
