/**
 * checkpoint 路径与文件系统纯辅助函数（从 checkpoint.service.ts 逐字迁出）。
 * 路径逃逸防护、realpath 解析与存在性探测集中在这里，供服务主体与 diff 辅助共用。
 */
import { lstat, readFile, realpath, stat, unlink } from 'node:fs/promises';
import type { Stats } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Db } from '../../repositories/db.js';
import { toPosix } from './checkpoint-util.js';
import { CheckpointPathError } from './checkpoint-errors.js';

/**
 * 解析调用方点名的路径。
 *  - `..` 穿越 / 空路径 → 抛 CheckpointPathError；
 *  - **绝对路径（R127-C1，与 R120-C2/R124-C1 根解析同族）**：落在工作区根之内 →
 *    接受（path.resolve 已把盘符大小写/分隔符归一）；越出根 → 按真实原因拒绝。
 *    原实现一律抛「只接受相对路径」，把区外/区内两种情形混成同一条误导信息，
 *    导致区内绝对路径的写前快照被无谓拒绝（本轮回滚点缺失）。
 */
export function resolveExplicitPath(rootAbs: string, raw: string): string {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new CheckpointPathError('文件路径不能为空');
  }
  const rel = raw.trim();
  if (path.isAbsolute(rel) || /^[a-zA-Z]:[\\/]/.test(rel) || rel.startsWith('\\\\')) {
    const abs = path.resolve(rel);
    if (!isInside(path.resolve(rootAbs), abs)) {
      throw new CheckpointPathError(`绝对路径越出工作区，已拒绝: ${rel}`);
    }
    return abs;
  }
  const parts = rel.split(/[\\/]+/).filter((p) => p !== '' && p !== '.');
  if (parts.some((p) => p === '..')) {
    throw new CheckpointPathError(`路径不允许包含 ".." 段: ${rel}`);
  }
  if (parts.length === 0) {
    throw new CheckpointPathError(`路径不能为空: ${rel}`);
  }
  const abs = path.resolve(rootAbs, ...parts);
  if (!isInside(path.resolve(rootAbs), abs)) {
    throw new CheckpointPathError(`路径越出工作区: ${rel}`);
  }
  return abs;
}

/**
 * 解析回滚的写入目标。
 *  - relPath 含 `..` → 拒绝；
 *  - 最近的**已存在**祖先目录 realpath 必须落在工作区内（防软链目录越界）；
 *  - 目标本身若是软链，先删掉再写（否则写穿软链会写到工作区外）。
 *
 * 返回的是**解析后**的父目录 + 文件名：写入落在已确认安全的父目录下，
 * 避免「判定之后父目录被换成软链」的 TOCTOU 窗口。
 */
export async function resolveWriteTarget(rootAbs: string, realRoot: string, relPath: string): Promise<string> {
  if (typeof relPath !== 'string' || relPath.trim() === '') {
    throw new CheckpointPathError('清单条目路径为空');
  }
  const parts = relPath.split(/[\\/]+/).filter((p) => p !== '' && p !== '.');
  if (parts.some((p) => p === '..')) {
    throw new CheckpointPathError(`路径不允许包含 ".." 段: ${relPath}`);
  }
  if (parts.length === 0) {
    throw new CheckpointPathError(`路径不能为空: ${relPath}`);
  }
  const target = path.resolve(rootAbs, ...parts);
  if (!isInside(path.resolve(rootAbs), target)) {
    throw new CheckpointPathError(`路径越出工作区: ${relPath}`);
  }

  // 目标本身是软链 → 先删，否则写穿软链会写到工作区外。
  // 必须在任何提前 return 之前做，否则「写穿软链」这条防护会被绕过。
  const lst = await lstat(target).catch((err) => {
    console.debug('[checkpoint] lstat 失败，按非软链处理:', String(err));
    return null;
  });
  if (lst?.isSymbolicLink()) {
    await unlink(target);
  }

  // 祖先目录 realpath 校验：防止 `工作区/link -> /etc` 这种「目录软链越界」。
  let ancestor = path.dirname(target);
  while (!(await pathExists(ancestor))) {
    const parent = path.dirname(ancestor);
    if (parent === ancestor) break;
    ancestor = parent;
  }
  if (await pathExists(ancestor)) {
    const realAncestor = await safeRealpath(ancestor);
    // 祖先可能就是工作区根本身（目标直接位于根下），这种情况必须放行。
    if (realAncestor !== realRoot && !isInside(realRoot, realAncestor)) {
      throw new CheckpointPathError(`写入目标越出工作区: ${relPath}`);
    }
    // 写入落在**解析后**的父目录下：判定后父目录被换成软链也写不到区外。
    const suffix = path.relative(ancestor, target);
    return path.join(realAncestor, suffix);
  }

  return target;
}

/** 路径是否位于 root 之内（严格：root 自身不算「在内」）。 */
export function isInside(root: string, target: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return false;
  return true;
}

/** realpath 失败时退回原路径（目标可能尚不存在）。 */
export async function safeRealpath(p: string): Promise<string> {
  try {
    return await realpath(p);
  } catch {
    return path.resolve(p);
  }
}

/** 路径是否存在（异步版 exists）。 */
export async function pathExists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

/**
 * 默认快照正文目录：<db 同级>/checkpoints。
 * 内存库（:memory:）没有同级目录 → 落到系统临时目录（此时 DB 本身也是临时的）。
 */
export function defaultBlobRoot(db: Db): string {
  let location: string | null = null;
  try {
    location = db.raw.location();
  } catch {
    location = null;
  }
  if (location && location !== ':memory:') {
    return path.join(path.dirname(path.resolve(location)), 'checkpoints');
  }
  return path.join(os.tmpdir(), 'codelens-checkpoints');
}

/** 回滚 / 回填共用的文件过滤集合（`opts.files` 非空才生效；路径统一 POSIX 归一）。 */
export function buildFileFilter(files: string[] | undefined): Set<string> | null {
  if (!files || files.length === 0) return null;
  return new Set(files.map((f) => toPosix(f).replace(/\\/g, '/')));
}

/** 读文件；不存在/不可读返回 null（回填 diff 时 before 缺失是正常状态）。 */
export async function readFileOrNull(file: string): Promise<Buffer | null> {
  try {
    return await readFile(file);
  } catch {
    return null;
  }
}

/** stat；不存在返回 null。 */
export async function statOrNull(file: string): Promise<Stats | null> {
  try {
    return await stat(file);
  } catch {
    return null;
  }
}
