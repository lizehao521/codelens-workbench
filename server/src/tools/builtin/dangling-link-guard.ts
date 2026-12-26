/**
 * 悬空软链闸（R6-Q2）：写路径上「目标不存在」的段，若其实是**解析不出目标**的符号链接，必须拒绝。
 *
 * 为什么需要独立一层：
 *   `path-jail` 判「新叶子」用的是 `existsSync` / `fs.access`，两者都会**透过**软链看目标
 *   （Windows 上 access 反而穿透不了，见 R6-Q3）。悬空链（链接在、目标不在）于是被判成
 *   「新叶子」→ `nearestExistingAncestor` 取父目录 realpath 再挂回叶子名 → 得到「沙箱内的
 *   那条链接本身」→ 判决 ok。随后 `fs.write` 的 `writeFile` 跟随链接，落到沙箱外的目标路径；
 *   `hardlink-guard` 拦不住（符号链接 lstat 的 nlink = 1、isDirectory() = false，两条都不命中）。
 *
 * 判决口径（只拒「悬空」，不拒「活的软链」）：
 *   从叶子沿缺失链向上走，遇到 lstat 拿得到、`exists` 却说不在的段，就用 realpath 判它
 *   解不解得开：解不开 → 悬空 → 拒绝；解得开 → 活链，返回 null（它的越界性已由祖先
 *   realpath + 越界判决处理，不归本闸）。上走途中一旦某段是真条目就停 —— 上方不存在
 *   「悬空但会被复用」的组合，多走只是白花 syscall。
 *
 * 测试备注（目的 / 运行方式 / 预期结果）：
 *   · 目的：钉住四件事 ——(a) 悬空链叶子写 → PATH_TRAVERSAL；(b) 悬空链中间目录 →
 *     同样拒绝（mkdir 会被链接带出沙箱）；(c) 活软链 + 真新叶子不受影响（不误杀）；
 *     (d) 该判决在 sync / async 两条路径上一致。
 *   · 运行：`cd server && npx vitest run src/tools/builtin/path-jail.dangling-link.test.ts`
 *     （另有 `tests/path-jail.test.ts` 作回归面）。
 *   · 预期：5/5 绿。把 `resolvesSync` 改成恒真，前三条必须转红。
 */

import { lstatSync, realpathSync } from 'node:fs';
import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import type { JailVerdict } from './path-jail.js';

type LstatLike = Awaited<ReturnType<typeof lstat>>;
type LstatFn = (p: string) => Promise<LstatLike>;
type RealpathFn = (p: string) => Promise<string>;

const OUTSIDE = 'PATH_OUTSIDE_SANDBOX' as const;
const TRAVERSAL = 'PATH_TRAVERSAL' as const;

function rejectUnreadable(): JailVerdict {
  return { ok: false, code: OUTSIDE, message: '无法读取写入路径段属性（EACCES/EPERM），按不可信目标拒绝' };
}

function rejectDangling(relative: string, segment: string): JailVerdict {
  return {
    ok: false,
    code: TRAVERSAL,
    message: `写入路径的 "${relative || segment}" 段是悬空符号链接，无法解析真实目标`,
  };
}

/** 「读不到属性」与「不存在」必须分开：读不到 = 不可信，不存在 = 新叶子。 */
function unreadable(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  return code === 'EACCES' || code === 'EPERM' || code === 'ELOOP';
}

function resolvesSync(link: string): boolean {
  try {
    realpathSync(link);
    return true;
  } catch {
    return false;
  }
}

async function resolves(link: string, realpathFn: RealpathFn): Promise<boolean> {
  try {
    await realpathFn(link);
    return true;
  } catch {
    return false;
  }
}

/** 沿缺失链上溯一层：到沙箱根 / 盘根（cursor === stop 或父 === 自身）返回 null（停止），否则返回父目录。 */
function stepUp(cursor: string, stop: string): string | null {
  const parent = path.dirname(cursor);
  return cursor === stop || parent === cursor ? null : parent;
}

/** 从 target 沿缺失链向上判「悬空软链」；命中返回拒绝判决，否则 null。 */
export function danglingLinkRejectionSync(target: string, stopAt: string): JailVerdict | null {
  const stop = path.resolve(stopAt);
  let cursor = target;
  for (;;) {
    const parent = stepUp(cursor, stop);
    if (parent === null) return null; // 到了沙箱根 / 盘根：剩余段都在根外，不归本闸（越界判决已先跑过）
    let stat: LstatLike;
    try {
      stat = lstatSync(cursor);
    } catch (err) {
      if (unreadable(err)) return rejectUnreadable();
      cursor = parent;
      continue;
    }
    // 真条目（普通文件/目录）到此为止；软链解得出目标也算到此为止（活链不归本闸）。
    if (!stat.isSymbolicLink()) return null;
    if (resolvesSync(cursor)) return null;
    return rejectDangling(path.relative(stop, cursor), cursor);
  }
}

/** 异步版（AUDIT-036：不阻塞事件循环；lstat/realpath 可注入，便于 stub 断言）。 */
export async function danglingLinkRejection(
  target: string,
  stopAt: string,
  lstatFn: LstatFn = lstat,
  realpathFn: RealpathFn = realpath,
): Promise<JailVerdict | null> {
  const stop = path.resolve(stopAt);
  let cursor = target;
  for (;;) {
    const parent = stepUp(cursor, stop);
    if (parent === null) return null;
    let stat: LstatLike;
    try {
      stat = await lstatFn(cursor);
    } catch (err) {
      if (unreadable(err)) return rejectUnreadable();
      cursor = parent;
      continue;
    }
    if (!stat.isSymbolicLink()) return null;
    if (await resolves(cursor, realpathFn)) return null;
    return rejectDangling(path.relative(stop, cursor), cursor);
  }
}
