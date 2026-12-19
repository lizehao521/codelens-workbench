/** Shared sandbox walker for code.search and fs.glob. */

import { open, readdir, realpath, stat } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { TextDecoder } from 'node:util';
import path from 'node:path';

/** Directories that must be skipped during traversal. */
export const SKIP_DIRS = ['node_modules', 'dist', 'coverage', '.git'] as const;

/** Maximum traversal depth (default 20). */
export const DEFAULT_MAX_DEPTH = 20;

/**
 * 绝对遍历深度上限。默认深度只是软限制：比 MAX_DEPTH 更深的匹配文件依然会被列出，
 * 直到触达本上限。触达时置位 depthTruncated，调用方可通过 wasDepthTruncated()
 * 得知「结果可能不完整」，不会静默丢弃。
 */
export const HARD_DEPTH_LIMIT = 64;

let depthTruncated = false;

/** 上一次（或当前）遍历是否因深度上限被截断（显式信号，替代静默丢弃）。 */
export function wasDepthTruncated(): boolean {
  return depthTruncated;
}

/** 清空深度截断标志，供调用方在开始新一轮遍历前重置。 */
export function resetDepthTruncation(): void {
  depthTruncated = false;
}

/** Maximum file size for code.search (10 MiB default). */
export const DEFAULT_MAX_FILE_SIZE = 10 * 1024 * 1024;

/**
 * Check if a directory name should be skipped.
 */
export function shouldSkipDir(name: string): boolean {
  return SKIP_DIRS.includes(name as (typeof SKIP_DIRS)[number]);
}

/**
 * Binary file detection: read first 512 bytes, check for null byte or high-bit byte ratio > 30%.
 * Returns true if the file should be skipped (is binary).
 */
export async function isBinaryFile(filePath: string, sampleSize = 512): Promise<boolean> {
  let handle: FileHandle | undefined;
  try {
    // 只读头部样本：原实现 readFile 读整个文件（上限 10MB）只为看前 512 字节，
    // 大仓遍历时把 IO 放大了上万倍。
    handle = await open(filePath, 'r');
    const sample = Buffer.alloc(Math.max(1, sampleSize));
    const { bytesRead } = await handle.read(sample, 0, sample.length, 0);
    return classifySampleIsBinary(sample.subarray(0, bytesRead));
  } catch {
    return true; // Skip on any error
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

/**
 * 判定头部样本是否为二进制。
 *
 * 判定顺序有讲究：**NUL 字节 → 二进制**（文本文件不会含 NUL），
 * 然后**先验 UTF-8 合法性**，最后才退回「高位字节占比 > 30%」的字节统计。
 *
 * 原实现只有量化比例这一条路，于是把大量带中文注释的 `.ts` 源码判成二进制并**静默跳过**
 * （实测 code.search 扫 325 文件、跳过 202，几乎覆盖全部测试文件）：UTF-8 中文
 * 每字符 3 字节且全部 ≥ 0x80，一段中文文档注释就能把比例顶到 30% 以上。
 * 先验 UTF-8 把这类合法文本排除在误判之外，比例统计只留给真正的非 UTF-8 字节流。
 */
function classifySampleIsBinary(sample: Buffer): boolean {
  if (sample.length === 0) return false; // empty file is not binary
  if (sample.includes(0x00)) return true;
  if (isUtf8Prefix(sample)) return false;
  let highBitCount = 0;
  for (const byte of sample) {
    if (byte >= 0x80) highBitCount++;
  }
  return highBitCount / sample.length > 0.3;
}

/**
 * 样本是否（至少是）合法 UTF-8 前缀。样本边界可能正好切开一个多字节字符，
 * 因此最多退掉尾部 3 个字节再严格解码一次；能解码即视为文本。
 */
function isUtf8Prefix(sample: Buffer): boolean {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  for (let trim = 0; trim <= 3 && trim < sample.length; trim += 1) {
    try {
      decoder.decode(sample.subarray(0, sample.length - trim));
      return true;
    } catch {
      // 尾部截断在多字节字符中间：再退一字节重试
    }
  }
  return false;
}

/**
 * Check if a file should be skipped (binary or too large).
 * Returns true if the file should be skipped.
 */
/** 跳过原因：'unreadable' 与尺寸无关，是 stat/open 失败（权限、断链、扫描期间被删）。 */
export type WalkSkipReason = 'binary' | 'size_exceeded' | 'unreadable';

export async function shouldSkipFile(filePath: string, maxFileSize: number = DEFAULT_MAX_FILE_SIZE): Promise<{ skipped: boolean; reason?: WalkSkipReason; size?: number; error?: string }> {
  try {
    const stats = await stat(filePath);
    if (stats.size > maxFileSize) {
      return { skipped: true, reason: 'size_exceeded', size: stats.size };
    }
    const isBinary = await isBinaryFile(filePath);
    if (isBinary) {
      return { skipped: true, reason: 'binary', size: stats.size };
    }
    return { skipped: false };
  } catch (error) {
    // 归因必须区分「太大」与「读不到」。原实现一律返回 size_exceeded/size:0，
    // 于是权限不足、悬空符号链接、扫描期间被删都伪装成「尺寸超限」，
    // 调用方按 reason 统计时永远看不到真实原因。这里显式归类并带上原始消息。
    return {
      skipped: true,
      reason: 'unreadable',
      size: 0,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Walk a directory tree, yielding file paths relative to the sandbox root.
 * Follows symlinks only if they resolve within the sandbox root.
 *
 * @param rootDir - The directory to start walking from
 * @param sandboxRoot - The sandbox root for computing relative paths
 * @param options - Options for the walk
 * @param options.maxDepth - Maximum depth (default: DEFAULT_MAX_DEPTH)
 * @param options.glob - Optional RegExp to filter files by basename (for code.search)
 * @param options.skipDirs - Directories to skip (default: SKIP_DIRS)
 * @param options.maxFileSize - Maximum file size in bytes (default: DEFAULT_MAX_FILE_SIZE)
 * @param options.followSymlinks - Whether to follow symlinks (default: false)
 */
export interface WalkFileResult {
  file: string;
  /** 文件（符号链接取链接本身）的绝对路径；供 allowedDirs 场景做匹配/回显。 */
  absolutePath?: string;
  skipped?: boolean;
  skipReason?: WalkSkipReason;
  size?: number;
  error?: string;
}

/** `file`（相对沙箱根）是否指向沙箱之外（allowedDirs 场景会带 `../` 前缀）。 */
export function isOutsideSandboxRelative(file: string): boolean {
  return file === '..' || /^\.\.[/\\]/.test(file) || path.isAbsolute(file);
}

export async function* walkFiles(
  rootDir: string,
  sandboxRoot: string,
  options: {
    maxDepth?: number;
    glob?: RegExp;
    skipDirs?: readonly string[];
    maxFileSize?: number;
    followSymlinks?: boolean;
    skipBinaryAndLarge?: boolean; // Only for code.search; fs.glob should not skip
    /** 每次遍历独立的深度截断状态；并发 walk 不得共用模块级全局位。 */
    depthState?: { truncated: boolean };
    /**
     * 取消信号（2026-12-20）：超时/中止后遍历必须**停下来**，而不是把长尾跑完。
     * 背景：工具已判超时，第一遍 walk 仍继续扫盘，重试又开一遍 → fs 长尾放大。
     * aborted 即收尾（生成器直接结束），调用方拿到的是「部分结果」。
     */
    signal?: AbortSignal;
  } = {}
): AsyncGenerator<WalkFileResult> {
  const { glob, skipDirs = SKIP_DIRS, maxFileSize = DEFAULT_MAX_FILE_SIZE, followSymlinks = false, skipBinaryAndLarge = false, signal } = options;

  // MAX_DEPTH 只作为文档化的「期望深度」，不再是硬截断点：
  // 未显式指定 maxDepth 时按 HARD_DEPTH_LIMIT 继续展开，保证比 MAX_DEPTH 更深的
  // 文件不会被静默丢弃；一旦真的触达上限，置位 depthTruncated 给出显式信号。
  const depthLimit = options.maxDepth !== undefined ? options.maxDepth : HARD_DEPTH_LIMIT;
  const depthState = options.depthState ?? { truncated: false };
  depthState.truncated = false;
  depthTruncated = false;

  // Windows 的 tmpdir 常是 8.3 短路径（ADMINI~1），而 path-jail 的 realpath 返回长路径
  // （Administrator）。两者直接做 path.relative 会算出 ../../../../../Administrator/...。
  // 统一归一化到同一 realpath 形式，保证返回的是沙箱相对路径。
  const realRoot = await realpath(rootDir).catch(() => path.resolve(rootDir));
  const realSandbox = await realpath(sandboxRoot).catch(() => path.resolve(sandboxRoot));

  async function* walk(currentDir: string, depth: number): AsyncGenerator<WalkFileResult> {
    if (signal?.aborted) return; // 已取消：不再展开（超时后不许继续跑长尾）
    if (depth > depthLimit) {
      // 触达深度上限：不再展开。
      // 置位 depthTruncated 表示「可能有更深的结果被截断」。
      // 例外：如果用户显式指定 maxDepth=0（不想要递归），触达 depth=1 属于预期行为，不视为截断。
      const userMaxDepth = options.maxDepth;
      if (userMaxDepth === undefined || userMaxDepth > 0) {
        depthState.truncated = true;
        depthTruncated = true;
      }
      return;
    }

    let entries;
    try {
      entries = await readdir(currentDir, { withFileTypes: true });
    } catch {
      return; // Skip unreadable directories
    }

    for (const entry of entries) {
      if (signal?.aborted) return; // 逐条判：一次 readdir 可能返回上千项
      const fullPath = path.join(currentDir, entry.name);

      // Handle symlinks
      if (entry.isSymbolicLink()) {
        if (!followSymlinks) {
          continue; // Skip symlinks entirely when not following
        }
        // Resolve symlink target
        let targetPath: string;
        try {
          targetPath = await realpath(fullPath);
        } catch {
          continue; // Skip unresolvable symlinks
        }
        // Check if target is within sandbox
        const relativeToSandbox = path.relative(realSandbox, targetPath);
        if (relativeToSandbox === '..' || /^\.\.[/\\]/.test(relativeToSandbox) || path.isAbsolute(relativeToSandbox)) {
          continue; // Skip symlinks that escape sandbox
        }
        // Compute the symlink's relative path (what we'll yield)
        const symlinkRelativePath = path.relative(realSandbox, fullPath).replace(/\\/g, '/');
        // Re-check if target is file or directory
        let targetStat;
        try {
          targetStat = await stat(targetPath);
        } catch {
          continue;
        }
        if (targetStat.isDirectory()) {
          if (skipDirs.includes(entry.name)) continue;
          yield* walk(targetPath, depth + 1);
        } else if (targetStat.isFile()) {
          // Check glob pattern against basename (use symlink name for glob matching)
          if (glob && !glob.test(entry.name)) continue;
          // Check file size and binary on target
          const skipCheck = await shouldSkipFile(targetPath, maxFileSize);
          if (skipCheck.skipped) {
            yield { file: symlinkRelativePath, absolutePath: fullPath, skipped: true, skipReason: skipCheck.reason, size: skipCheck.size };
            continue;
          }
          // Yield the symlink's path, not the target's path
          yield { file: symlinkRelativePath, absolutePath: fullPath };
        }
        continue;
      }

      if (entry.isDirectory()) {
        if (skipDirs.includes(entry.name)) {
          continue;
        }
        yield* walk(fullPath, depth + 1);
      } else if (entry.isFile()) {
        // Check glob pattern against basename (for code.search)
        if (glob && !glob.test(entry.name)) {
          continue;
        }
        // Check file size and binary only if skipBinaryAndLarge is true (for code.search)
        if (skipBinaryAndLarge) {
          const skipCheck = await shouldSkipFile(fullPath, maxFileSize);
          if (skipCheck.skipped) {
            const relativePath = path.relative(realSandbox, fullPath).replace(/\\/g, '/');
            yield { file: relativePath, absolutePath: fullPath, skipped: true, skipReason: skipCheck.reason, size: skipCheck.size };
            continue;
          }
        }
        // Return path relative to sandbox root
        const relativePath = path.relative(realSandbox, fullPath).replace(/\\/g, '/');
        yield { file: relativePath, absolutePath: fullPath };
      }
    }
  }

  yield* walk(realRoot, 0);
}