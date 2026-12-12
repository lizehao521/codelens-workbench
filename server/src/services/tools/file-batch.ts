/** 批次写前快照：覆盖 fs.write 的文件与目录目标，失败时逆序恢复。 */
import { lstat, mkdir, readFile, readdir, readlink, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

interface WriteLike {
  definition: { name: string };
  verdict: { effect?: { items?: Array<{ path: string; kind: string }> } };
}

export type FileSnapshot =
  | { kind: 'file'; absolutePath: string; content: Buffer | null }
  | { kind: 'dir'; absolutePath: string; existed: boolean }
  | { kind: 'symlink'; absolutePath: string; target: string };

/** 依 lstat 类型记录目标；目录递归展开，悬空软链记录 link target。 */
async function snapshotPath(
  absolutePath: string,
  expectedKind: string,
  seen: Set<string>,
  snapshots: FileSnapshot[],
): Promise<void> {
  if (seen.has(absolutePath)) return;
  seen.add(absolutePath);
  let info;
  try {
    info = await lstat(absolutePath);
  } catch {
    // 原目标不存在：目录按“缺失目录”记录，其余按“缺失文件”记录（回滚时 rm force）。
    snapshots.push(expectedKind === 'dir'
      ? { kind: 'dir', absolutePath, existed: false }
      : { kind: 'file', absolutePath, content: null });
    return;
  }
  if (info.isSymbolicLink()) {
    try {
      snapshots.push({ kind: 'symlink', absolutePath, target: await readlink(absolutePath) });
    } catch {
      snapshots.push({ kind: 'file', absolutePath, content: null });
    }
    return;
  }
  if (info.isDirectory()) {
    snapshots.push({ kind: 'dir', absolutePath, existed: true });
    let entries;
    try {
      entries = await readdir(absolutePath, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      await snapshotPath(path.join(absolutePath, entry.name), entry.isDirectory() ? 'dir' : 'file', seen, snapshots);
    }
    return;
  }
  try {
    snapshots.push({ kind: 'file', absolutePath, content: await readFile(absolutePath) });
  } catch {
    snapshots.push({ kind: 'file', absolutePath, content: null });
  }
}

export async function collectWriteSnapshots(items: WriteLike[], sandboxRoot: string): Promise<FileSnapshot[]> {
  const seen = new Set<string>();
  const snapshots: FileSnapshot[] = [];
  for (const item of items) {
    if (item.definition.name !== 'fs.write') continue;
    for (const effect of item.verdict.effect?.items ?? []) {
      if (effect.kind !== 'file' && effect.kind !== 'dir') continue;
      const absolutePath = path.isAbsolute(effect.path) ? effect.path : path.resolve(sandboxRoot, effect.path);
      await snapshotPath(absolutePath, effect.kind, seen, snapshots);
    }
  }
  return snapshots;
}

/** 恢复快照；返回实际恢复/删除的路径数。 */
export async function restoreWriteSnapshots(snapshots: FileSnapshot[]): Promise<number> {
  let restored = 0;
  const byDepth = (a: FileSnapshot, b: FileSnapshot): number => a.absolutePath.length - b.absolutePath.length;

  // 先重建“原本存在”的目录（父目录先于子目录），再恢复文件/软链，最后删掉原本不存在的目录。
  for (const snapshot of snapshots.filter((s) => s.kind === 'dir' && s.existed).sort(byDepth)) {
    try {
      await mkdir(snapshot.absolutePath, { recursive: true });
      restored += 1;
    } catch { /* 单条恢复失败不阻断其它文件；调用方会看到 summary 中的回滚提示。 */ }
  }
  for (const snapshot of [...snapshots].reverse()) {
    try {
      if (snapshot.kind === 'dir') continue;
      if (snapshot.kind === 'symlink') {
        await rm(snapshot.absolutePath, { force: true, recursive: true });
        await symlink(snapshot.target, snapshot.absolutePath);
      } else if (snapshot.content === null) {
        await rm(snapshot.absolutePath, { force: true, recursive: true });
      } else {
        await mkdir(path.dirname(snapshot.absolutePath), { recursive: true });
        await writeFile(snapshot.absolutePath, snapshot.content);
      }
      restored += 1;
    } catch { /* 同上 */ }
  }
  for (const snapshot of snapshots.filter((s) => s.kind === 'dir' && !s.existed).sort((a, b) => b.absolutePath.length - a.absolutePath.length)) {
    try {
      await rm(snapshot.absolutePath, { force: true, recursive: true });
      restored += 1;
    } catch { /* 同上 */ }
  }
  return restored;
}