/**
 * checkpoint manifest / diff / 回滚恢复纯辅助函数（从 checkpoint.service.ts 逐字迁出）。
 * 类型 RunFileDiff / CheckpointManifestEntry 仅以 type 形式从服务入口导入，编译后完全擦除。
 */
import { copyFile, lstat, mkdir, readFile, realpath, unlink } from 'node:fs/promises';
import path from 'node:path';
import { lineDiff, renderUnified } from '../../tools/builtin/text-diff.tool.js';
import { isCredentialPath, sha256File } from './checkpoint-util.js';
import { CheckpointManifestError, CheckpointPathError } from './checkpoint-errors.js';
import {
  isInside,
  pathExists,
  readFileOrNull,
  resolveExplicitPath,
  resolveWriteTarget,
  statOrNull,
} from './checkpoint-path-utils.js';
import type { CheckpointManifestEntry, RunFileDiff } from './checkpoint.service.js';

/** 解析落库的 diff_json；损坏/缺失一律当空（不影响撤销主流程）。 */
export function parseDiffs(raw: string | null): RunFileDiff[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as RunFileDiff[]) : [];
  } catch {
    return [];
  }
}

/** 解析 DB 里的清单；损坏即抛错（静默当成空清单会让回滚「假装成功」）。 */
export function parseManifest(raw: string): CheckpointManifestEntry[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new CheckpointManifestError('快照清单不是合法 JSON');
  }
  if (!Array.isArray(parsed)) {
    throw new CheckpointManifestError('快照清单格式错误：应为数组');
  }
  const out: CheckpointManifestEntry[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const e = item as Partial<CheckpointManifestEntry>;
    if (typeof e.relPath !== 'string' || typeof e.sha256 !== 'string') continue;
    if (typeof e.blobPath !== 'string' || typeof e.size !== 'number') continue;
    out.push({ relPath: e.relPath, sha256: e.sha256, size: e.size, blobPath: e.blobPath });
  }
  return out;
}

/** 二进制或超大文件（>512KB）判定：不做行级 diff（含 NUL 字节或超阈值）。 */
export function isBinaryOrLarge(buf: Buffer | null): boolean {
  if (!buf) return false;
  return buf.includes(0) || buf.length > 512 * 1024;
}

/** 行级 diff 渲染（二进制/大文件直接给占位文本；普通文本截到 8000 字符）。 */
export function renderEntryDiff(beforeBuf: Buffer | null, afterBuf: Buffer | null): { added: number; removed: number; diff: string } {
  if (isBinaryOrLarge(beforeBuf) || isBinaryOrLarge(afterBuf)) {
    return { added: 0, removed: 0, diff: '[二进制或大文件：未做行级 diff]' };
  }
  const left = beforeBuf ? beforeBuf.toString('utf8').split('\n') : [];
  const right = afterBuf ? afterBuf.toString('utf8').split('\n') : [];
  const rendered = renderUnified(lineDiff(left, right), 3);
  return { added: rendered.additions, removed: rendered.deletions, diff: rendered.text.slice(0, 8000) };
}

/** 回滚：撤销本 run 通过 create 新建的文件（仅删内容仍等于记录 after sha 的；其余记 kept）。 */
export async function deleteCreatedFiles(
  rootAbs: string,
  realRoot: string,
  diffs: RunFileDiff[],
  filter: Set<string> | null,
): Promise<{ deleted: string[]; kept: string[] }> {
  const deleted: string[] = [];
  const kept: string[] = [];
  for (const file of diffs) {
    if (file.operation !== 'create' || !file.afterSha256) continue;
    if (filter && !filter.has(file.path)) continue;
    const relPath = file.path;
    try {
      const target = await resolveExplicitPath(rootAbs, relPath);
      const real = await realpath(target);
      if (!isInside(realRoot, real)) throw new CheckpointPathError(`删除目标越出工作区: ${relPath}`);
      const lst = await lstat(target);
      if (!lst.isFile()) {
        kept.push(relPath);
        continue;
      }
      const digest = await sha256File(target);
      if (digest !== file.afterSha256) {
        kept.push(relPath);
        continue;
      }
      await unlink(target);
      deleted.push(relPath);
    } catch {
      // 文件已不存在 → 无需删除（也不记 kept：撤销目标状态已满足）。
      // 其余异常一律按「保留」处理，绝不静默删除。
      if (await pathExists(path.resolve(rootAbs, ...relPath.split('/')))) kept.push(relPath);
    }
  }
  return { deleted, kept };
}

/** 回滚：把清单里的每个文件写回快照内容（写回后逐个 sha256 校验；单文件失败不中断）。 */
export async function restoreManifestEntries(
  rootAbs: string,
  realRoot: string,
  blobRoot: string,
  manifest: CheckpointManifestEntry[],
): Promise<{ restored: string[]; failed: string[] }> {
  const restored: string[] = [];
  const failed: string[] = [];
  for (const entry of manifest) {
    const relPath = entry.relPath;
    try {
      const target = await resolveWriteTarget(rootAbs, realRoot, relPath);
      const blobAbs = path.join(blobRoot, ...entry.blobPath.split('/'));
      if (!isInside(blobRoot, blobAbs)) {
        throw new CheckpointPathError(`快照正文路径越界: ${entry.blobPath}`);
      }
      await mkdir(path.dirname(target), { recursive: true });
      await copyFile(blobAbs, target);
      // 写回后校验：正文被篡改/拷贝出错都必须被看见，不能报「成功」。
      const digest = await sha256File(target);
      if (digest !== entry.sha256) {
        throw new Error(`写回后 sha256 校验失败: ${relPath}`);
      }
      restored.push(relPath);
    } catch {
      // 单文件失败不中断整批：其余文件照常回滚。
      failed.push(relPath);
    }
  }
  return { restored, failed };
}

export interface AfterDiffResult {
  diff: RunFileDiff;
  afterEntry: CheckpointManifestEntry | null;
}

/** 回填：对 before 清单里的一个文件计算 after sha256 + 行级 diff（文件被删则 after 为 null）。 */
export async function buildAfterDiffForEntry(
  entry: CheckpointManifestEntry,
  rootAbs: string,
  blobRoot: string,
): Promise<AfterDiffResult | null> {
  const abs = path.join(rootAbs, ...entry.relPath.split('/'));
  if (!isInside(rootAbs, abs)) return null;

  const beforeAbs = path.join(blobRoot, ...entry.blobPath.split('/'));
  const beforeBuf = await readFileOrNull(beforeAbs);
  const afterStat = await statOrNull(abs);
  let afterBuf: Buffer | null = null;
  let afterSha: string | null = null;
  let afterBytes: number | null = null;
  let afterEntry: CheckpointManifestEntry | null = null;
  if (afterStat?.isFile()) {
    try {
      const buf = await readFile(abs);
      const sha = await sha256File(abs);
      afterBuf = buf;
      afterSha = sha;
      afterBytes = afterStat.size;
      afterEntry = { relPath: entry.relPath, sha256: sha, size: afterBytes, blobPath: '' };
    } catch {
      afterBuf = null;
    }
  }

  const rendered = renderEntryDiff(beforeBuf, afterBuf);
  return {
    afterEntry,
    diff: {
      path: entry.relPath,
      operation: 'write',
      beforeSha256: entry.sha256,
      afterSha256: afterSha,
      beforeBytes: entry.size,
      afterBytes,
      added: rendered.added,
      removed: rendered.removed,
      diff: rendered.diff,
    },
  };
}

/** 回填：新建文件（create）——before 为空、after 为实际落盘内容；不存在/不可读返回 null。 */
export async function buildCreatedDiff(
  relPath: string,
  rootAbs: string,
  before: CheckpointManifestEntry[],
  diffs: RunFileDiff[],
): Promise<{ diff: RunFileDiff; afterEntry: CheckpointManifestEntry } | null> {
  if (isCredentialPath(relPath)) return null;
  if (before.some((entry) => entry.relPath === relPath)) return null;
  if (diffs.some((d) => d.path === relPath)) return null;
  const abs = path.join(rootAbs, ...relPath.split('/'));
  if (!isInside(rootAbs, abs)) return null;

  const afterStat = await statOrNull(abs);
  if (!afterStat?.isFile()) return null;

  let afterBuf: Buffer | null = null;
  let afterSha: string;
  try {
    afterBuf = await readFile(abs);
    afterSha = await sha256File(abs);
  } catch {
    return null;
  }
  const afterEntry: CheckpointManifestEntry = { relPath, sha256: afterSha, size: afterStat.size, blobPath: '' };

  const rendered = renderEntryDiff(null, afterBuf);
  return {
    afterEntry,
    diff: {
      path: relPath,
      operation: 'create',
      beforeSha256: null,
      beforeBytes: null,
      afterSha256: afterSha,
      afterBytes: afterStat.size,
      added: rendered.added,
      removed: 0,
      diff: rendered.diff,
    },
  };
}
