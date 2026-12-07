/** Shared sandbox walker for code.search and fs.glob. */

import { readdir, realpath, stat } from 'node:fs/promises';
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
  try {
    const { readFile } = await import('node:fs/promises');
    const buffer = await readFile(filePath, { encoding: null });
    if (buffer.length === 0) return false; // empty file is not binary
    const sample = buffer.subarray(0, Math.min(sampleSize, buffer.length));
    // Check for null byte
    if (sample.includes(0x00)) return true;
    // Check high-bit byte ratio (> 30%)
    let highBitCount = 0;
    for (const byte of sample) {
      if (byte >= 0x80) highBitCount++;
    }
    return highBitCount / sample.length > 0.3;
  } catch {
    return true; // Skip on any error
  }
}

/**
 * Check if a file should be skipped (binary or too large).
 * Returns true if the file should be skipped.
 */
export async function shouldSkipFile(filePath: string, maxFileSize: number = DEFAULT_MAX_FILE_SIZE): Promise<{ skipped: boolean; reason?: 'binary' | 'size_exceeded'; size?: number }> {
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
  } catch {
    return { skipped: true, reason: 'size_exceeded', size: 0 }; // Skip on any error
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
  skipped?: boolean;
  skipReason?: 'binary' | 'size_exceeded';
  size?: number;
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
  } = {}
): AsyncGenerator<WalkFileResult> {
  const { glob, skipDirs = SKIP_DIRS, maxFileSize = DEFAULT_MAX_FILE_SIZE, followSymlinks = false, skipBinaryAndLarge = false } = options;

  // MAX_DEPTH 只作为文档化的「期望深度」，不再是硬截断点：
  // 未显式指定 maxDepth 时按 HARD_DEPTH_LIMIT 继续展开，保证比 MAX_DEPTH 更深的
  // 文件不会被静默丢弃；一旦真的触达上限，置位 depthTruncated 给出显式信号。
  const depthLimit = options.maxDepth !== undefined ? options.maxDepth : HARD_DEPTH_LIMIT;
  depthTruncated = false;

  // Windows 的 tmpdir 常是 8.3 短路径（ADMINI~1），而 path-jail 的 realpath 返回长路径
  // （Administrator）。两者直接做 path.relative 会算出 ../../../../../Administrator/...。
  // 统一归一化到同一 realpath 形式，保证返回的是沙箱相对路径。
  const realRoot = await realpath(rootDir).catch(() => path.resolve(rootDir));
  const realSandbox = await realpath(sandboxRoot).catch(() => path.resolve(sandboxRoot));

  async function* walk(currentDir: string, depth: number): AsyncGenerator<WalkFileResult> {
    if (depth > depthLimit) {
      // 触达深度上限：不再展开。
      // 置位 depthTruncated 表示「可能有更深的结果被截断」。
      // 例外：如果用户显式指定 maxDepth=0（不想要递归），触达 depth=1 属于预期行为，不视为截断。
      const userMaxDepth = options.maxDepth;
      if (userMaxDepth === undefined || userMaxDepth > 0) {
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
            yield { file: symlinkRelativePath, skipped: true, skipReason: skipCheck.reason, size: skipCheck.size };
            continue;
          }
          // Yield the symlink's path, not the target's path
          yield { file: symlinkRelativePath };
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
            yield { file: relativePath, skipped: true, skipReason: skipCheck.reason, size: skipCheck.size };
            continue;
          }
        }
        // Return path relative to sandbox root
        const relativePath = path.relative(realSandbox, fullPath).replace(/\\/g, '/');
        yield { file: relativePath };
      }
    }
  }

  yield* walk(realRoot, 0);
}