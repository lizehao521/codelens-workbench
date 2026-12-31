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

/** 误把 `--root=` 指到 `<repo>/server` 的识别：server 有 package.json 且上级有 scripts/ 或 config/。 */
function isRepoServerDir(dir) {
  return (
    existsSync(join(dir, 'package.json')) &&
    (existsSync(join(dir, '..', 'scripts')) || existsSync(join(dir, '..', 'config')))
  );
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
 * @returns {{ root: string, source: 'explicit' | 'cwd' | 'here', rejected?: string, warning?: string }}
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
    if (isRepoServerDir(abs)) {
      const parent = resolve(abs, '..');
      return {
        root: parent,
        source: 'explicit',
        correctedFrom: abs,
        warning: `--root=${raw} 指向的是 server 目录（${abs}），已按仓库根处理：${parent}`,
      };
    }
    return { root: abs, source: 'explicit' };
  }
  const cwd = process.cwd();
  if (existsSync(join(cwd, 'server')) || existsSync(join(cwd, 'scripts'))) {
    return { root: resolve(cwd), source: 'cwd' };
  }
  return { root: rootFromHere(url, up), source: 'here' };
}

/**
 * 闸脚本入口（R132-C2）：resolveGateRoot + 告警/拒绝处理收在一处。
 * `--root=<repo>/server` → stderr 告警并返回纠正后的仓库根；拒绝（不存在/空值）→ stderr + exit 1。
 * @param {string[]} argv  进程参数（`process.argv` 或 `slice(2)` 均可）
 * @param {string} url     调用方传 `import.meta.url`
 * @param {number} up      向上跳几层（默认 1）
 * @param {string} tag     日志前缀（如 'check-value'）
 * @returns {string} 解析后的仓库根
 */
export function gateRootOrExit(argv, url, up = 1, tag = 'gate') {
  const g = resolveGateRoot(argv, url, up);
  if (g.warning) process.stderr.write(`[${tag}] ${g.warning}\n`);
  if (g.rejected) {
    process.stderr.write(`[${tag}] --root= 被拒绝：${g.rejected}\n`);
    process.exit(1);
  }
  return g.root;
}
