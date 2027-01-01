/**
 * checkpoint-walk —— 快照候选收集与安全判定（R148-T3-C5 自 checkpoint.service.ts L707–L913 抽出，零行为变化）。
 *
 * 原为 CheckpointService 的 5 个私有方法；抽出后 this.blobRoot 改为显式参数 blobRoot，其余判定逐条保留。
 */
import { lstat, readdir, realpath, stat } from 'node:fs/promises';
import type { Dirent, Stats } from 'node:fs';
import path from 'node:path';
import type { CaptureCandidate } from './checkpoint-capture.js';
import { bump, toPosix } from './checkpoint-util.js';
import { CheckpointPathError } from './checkpoint-errors.js';
import { isInside, resolveExplicitPath } from './checkpoint-path-utils.js';

/** 一律跳过的目录名（任意层级）。 */
const SKIP_DIR_NAMES = new Set(['node_modules']);

/**
 * 收集待捕获文件（绝对路径，已按 root 归一）。
 *
 * 显式清单与全量遍历共用同一套安全判定：
 *  - `..` 穿越 / 越出根的绝对路径 → 抛 CheckpointPathError（调用方点名的文件抓不到必须让它知道）；
 *    根**之内**的绝对路径（R127-C1）归一为区内路径后照常捕获；
 *  - 指向工作区外的符号链接（含**祖先目录**是软链的情形）→ 拒绝：
 *    显式点名时抛错；全量遍历时记入 skipped，不进快照；
 *  - 目录 / 隐藏目录 / node_modules → 跳过。
 */
export async function collectCandidates(
  rootAbs: string,
  realRoot: string,
  explicitFiles: string[] | undefined,
  skipped: Map<string, number>,
  blobRoot: string,
): Promise<CaptureCandidate[]> {
  if (explicitFiles !== undefined) {
    const out: CaptureCandidate[] = [];
    for (const raw of explicitFiles) {
      const abs = resolveExplicitPath(rootAbs, raw);
      // 点名的是**目录** → 递归展开成目录下的文件。
      // 原因：`fs.write` 的 purge 操作会「删掉整个目录再重建空目录」，
      // 而调用方传给白名单的是**目录路径**。若这里把目录直接跳过，
      // purge 就会「拍不到任何文件」——安全网在最该兜底的批量破坏操作上失效。
      if (await isSafeDir(abs, realRoot, skipped)) {
        out.push(...(await walk(abs, rootAbs, realRoot, skipped, blobRoot)));
        continue;
      }
      const safe = await resolveSafeSource(abs, realRoot, skipped, true);
      if (safe) out.push({ relPath: toPosix(path.relative(rootAbs, abs)), src: safe });
    }
    return out;
  }
  return walk(rootAbs, rootAbs, realRoot, skipped, blobRoot);
}

/**
 * 该路径是否是一个**可安全遍历的目录**。
 *
 * 目录软链指向区外 → 拒绝并抛错（与文件同一把尺子）。
 *
 * 注意：这里返回的是布尔，不是 realpath —— 遍历要用**词法路径**，
 * 因为清单里的 relPath 必须相对 rootAbs 用词法路径算
 * （realpath 会把 Windows 的 8.3 短路径展开成长路径，relative 会算出 `..\..\`）。
 * 目录内每个文件的 realpath 判定由 `resolveSafeSource` 逐个做，不在这里省。
 */
async function isSafeDir(
  abs: string,
  realRoot: string,
  skipped: Map<string, number>,
): Promise<boolean> {
  let lst: Stats;
  try {
    lst = await lstat(abs);
  } catch {
    return false; // 不存在：交给 resolveSafeSource 记 'missing'
  }
  if (!lst.isDirectory() && !lst.isSymbolicLink()) return false;

  let real: string;
  try {
    real = await realpath(abs);
  } catch {
    return false;
  }
  if (!isInside(realRoot, real)) {
    bump(skipped, 'symlink-escape');
    throw new CheckpointPathError(`路径指向工作区外，已拒绝: ${abs}`);
  }
  const target = await stat(abs).catch((err) => {
    console.debug('[checkpoint] stat 失败，按不存在处理:', String(err));
    return null;
  });
  return target?.isDirectory() === true;
}

/** 目录项分流：隐藏/跳过目录与快照正文目录记 skipped，其余入栈（C14 消嵌套：从 walk 抽出）。 */
function pushDirOrSkip(
  stack: string[],
  entry: Dirent,
  abs: string,
  skipped: Map<string, number>,
  blobRoot: string,
): void {
  if (SKIP_DIR_NAMES.has(entry.name) || entry.name.startsWith('.')) {
    bump(skipped, entry.name.startsWith('.') ? 'hidden-dir' : 'skipped-dir');
    return;
  }
  // 快照正文目录绝不进快照（否则快照会把自己的上一份快照再拍一遍）。
  if (path.resolve(abs) === blobRoot) {
    bump(skipped, 'blob-dir');
    return;
  }
  stack.push(abs);
}

/** 递归遍历工作区（显式栈，避免深目录爆栈）。 */
async function walk(
  startDir: string,
  rootAbs: string,
  realRoot: string,
  skipped: Map<string, number>,
  blobRoot: string,
): Promise<CaptureCandidate[]> {
  const out: CaptureCandidate[] = [];
  const stack: string[] = [startDir];
  while (stack.length > 0) {
    const dir = stack.pop() as string;
    let entries: Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      bump(skipped, 'unreadable');
      continue;
    }
    // 稳定排序：快照内容必须可复现，不能依赖文件系统的返回顺序。
    const sorted = [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of sorted) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        pushDirOrSkip(stack, entry, abs, skipped, blobRoot);
        continue;
      }
      if (!entry.isSymbolicLink() && !entry.isFile()) {
        bump(skipped, 'unsupported');
        continue;
      }
      // 软链与普通文件同样要过 realpath 判定：祖先目录可能是软链。
      const safe = await resolveSafeSource(abs, realRoot, skipped, false);
      if (safe) out.push({ relPath: toPosix(path.relative(rootAbs, abs)), src: safe });
    }
  }
  return out;
}

/** 目录（含目录软链）不作为文件捕获；目录软链不递归（防环），区外的目录软链算越界。 */
async function noteDirectoryCandidate(
  abs: string,
  realRoot: string,
  skipped: Map<string, number>,
  explicit: boolean,
  isSymbolicLink: boolean,
): Promise<null> {
  let real: string;
  try {
    real = await realpath(abs);
  } catch {
    bump(skipped, 'broken-symlink');
    return null;
  }
  if (!isInside(realRoot, real)) {
    bump(skipped, 'symlink-escape');
    if (explicit) {
      throw new CheckpointPathError(`符号链接指向工作区外，已拒绝: ${abs}`);
    }
    return null;
  }
  bump(skipped, isSymbolicLink ? 'symlink-dir' : 'skipped-dir');
  return null;
}

/** 指向区内的软链：按其目标文件处理（复制内容，不复制链接本身）；目标不是普通文件则记 unsupported。 */
async function isSafeSymlinkTarget(abs: string, skipped: Map<string, number>): Promise<boolean> {
  const target = await stat(abs).catch((err) => {
    console.debug('[checkpoint] 软链目标 stat 失败，按不支持处理:', String(err));
    return null;
  });
  if (!target || !target.isFile()) {
    bump(skipped, 'unsupported');
    return false;
  }
  return true;
}

/**
 * 把候选路径解析成**可安全复制**的源路径。
 *
 * 返回 realpath（已确认在工作区内）；不可用时返回 null。
 *
 * 为什么每个文件都要 realpath（不只是软链）：
 * `root/sub -> /etc` 时，`root/sub/passwd` 的 lstat 看着是**普通文件**
 * （lstat 只解析最后一段），只有 realpath 才看得出整条链其实指向区外。
 * 只对「末段是软链」做检查会漏掉这一类越界读。
 */
async function resolveSafeSource(
  abs: string,
  realRoot: string,
  skipped: Map<string, number>,
  explicit: boolean,
): Promise<string | null> {
  let lst: Stats;
  try {
    lst = await lstat(abs);
  } catch {
    bump(skipped, 'missing');
    return null;
  }

  if (lst.isDirectory()) {
    // 目录（含目录软链）：不作为文件捕获。
    // 目录软链不递归（防环），区外的目录软链算越界。
    return noteDirectoryCandidate(abs, realRoot, skipped, explicit, lst.isSymbolicLink());
  }

  let real: string;
  try {
    real = await realpath(abs);
  } catch {
    bump(skipped, 'broken-symlink');
    if (explicit) {
      throw new CheckpointPathError(`符号链接无法解析: ${abs}`);
    }
    return null;
  }

  // 核心判定：解析后的整条链必须仍落在工作区内。
  if (!isInside(realRoot, real)) {
    bump(skipped, 'symlink-escape');
    if (explicit) {
      throw new CheckpointPathError(`路径指向工作区外，已拒绝: ${abs}`);
    }
    return null;
  }

  if (!lst.isFile() && !lst.isSymbolicLink()) {
    bump(skipped, 'unsupported');
    return null;
  }
  if (lst.isSymbolicLink() && !(await isSafeSymlinkTarget(abs, skipped))) return null;

  // 返回 realpath：复制源用已确认安全的路径，
  // 即使判定之后软链被换成别的目标，复制到的仍是判定时那个区内文件。
  return real;
}
