/**
 * PATH → 可执行文件搜索目录的净化层（纯函数，不碰 fs）。
 *
 * 为什么不直接用 `PATH.split(delimiter)`：PATH 里的 `.`、空段、相对段都是**相对
 * 当前工作目录**解析的，而 `sys.exec` 的 cwd 由调用方指定（沙箱内或授权目录内）。
 * 若不过滤，白名单就名不副实：Agent 先用 `fs.write` 在 cwd 落一个 `git.exe`，
 * 再用 `command: "git"` 发起调用 —— 名字过了白名单，执行的是刚写进去的文件。
 * 白名单要成立，解析出的路径就必须与 cwd 无关。
 */

import path from 'node:path';

/** 只保留绝对路径段；相对段 / 空段一律丢弃（Windows 的 `C:bin` 也算相对，一并丢）。 */
export function absolutePathSegments(pathValue: string, delimiter: string = path.delimiter): string[] {
  return pathValue
    .split(delimiter)
    .filter((segment) => segment.length > 0 && path.isAbsolute(segment));
}