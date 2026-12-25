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
import { dirname, resolve } from 'node:path';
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
