/**
 * D31：hardlink 不改变路径、realpath 也解析不出逃逸（inode 与沙箱外文件相同），
 * nlink>1 是唯一可靠信号。拒绝所有指向沙箱内的硬链接文件（保守策略：合法硬链接
 * 罕见，安全性优先）。
 */

import { lstatSync } from 'node:fs';
import { lstat } from 'node:fs/promises';
import type { JailVerdict } from './path-jail.js';

/**
 * 读不到属性时的判决：`ENOENT` 放行（新叶子，后续会建文件），`EACCES`/`EPERM` 拒绝。
 *
 * 「读不到 ≠ 不存在」：原先一个裸 `catch {}` 把两者合并成「放行」，
 * 于是无权限读取的目标（最可能正是沙箱外那些）拿到了与「普通文件」相同的结论。
 */
function unreadableVerdict(err: unknown): JailVerdict | null {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  if (code === 'EACCES' || code === 'EPERM') {
    return { ok: false, code: 'PATH_OUTSIDE_SANDBOX', message: '无法读取目标属性（EACCES/EPERM），按不可信目标拒绝' };
  }
  return null;
}

export function hardlinkRejectionSync(realTarget: string): JailVerdict | null {
  try {
    const stat = lstatSync(realTarget);
    if (!stat.isDirectory() && stat.nlink > 1) {
      return { ok: false, code: 'PATH_OUTSIDE_SANDBOX', message: '拒绝硬链接文件（可能指向沙箱外）' };
    }
  } catch (err) {
    return unreadableVerdict(err);
  }
  return null;
}

export async function hardlinkRejection(realTarget: string): Promise<JailVerdict | null> {
  try {
    const stat = await lstat(realTarget);
    if (!stat.isDirectory() && stat.nlink > 1) {
      return { ok: false, code: 'PATH_OUTSIDE_SANDBOX', message: '拒绝硬链接文件（可能指向沙箱外）' };
    }
  } catch (err) {
    return unreadableVerdict(err);
  }
  return null;
}

/*
 * ── 测试运行备注（目的 / 运行方式 / 预期结果）──────────────────────────────
 * 目的：硬链接（inode 相同、realpath 解析不出逃逸）必须被拒；读不到属性时
 *       ENOENT 放行、EACCES/EPERM 拒绝 —— 钉住「读不到 ≠ 不存在」。
 * 运行：`cd server && npx vitest run tests/path-jail.test.ts`（硬链接分支经 path-jail 间接覆盖）。
 *       无独立用例时用探针（Node ≥22.6 直跑 TS，一行执行）：
 *       `cd server && node --experimental-strip-types --input-type=module -e "import('./src/tools/builtin/hardlink-guard.ts').then(m=>console.log(JSON.stringify(m.hardlinkRejectionSync('./package.json'))))"`
 * 预期：普通文件（nlink=1）→ `null`；`ln` 造出的硬链接 → 非空 verdict 且
 *       code=`PATH_OUTSIDE_SANDBOX`；把 `unreadableVerdict` 的 EACCES 分支删掉，权限用例必须转红。
 */
