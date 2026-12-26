/**
 * checkpoint.capture 的落盘/收尾步骤（C11 消 B：从 checkpoint.service.ts 抽出，行为逐字不变）。
 *
 * 类型依赖来自 checkpoint.service.ts 的是 import type（编译期擦除），运行时依赖只走
 * checkpoint-util.ts —— 不构成运行时循环依赖。
 */
import { chmod, copyFile, mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import type { CheckpointRepository } from '../../repositories/checkpoint.repository.js';
import type { CaptureOptions, CheckpointManifestEntry, CheckpointSummary } from './checkpoint.service.js';
import { bump, buildLabel, isCredentialPath, sha256File, skippedReport } from './checkpoint-util.js';

/**
 * 一个待捕获文件：**清单里记什么** 与 **实际从哪复制** 是两件事。
 *
 *  - `relPath`：相对 root 的 POSIX 路径 —— 由**原始路径**算出（不是 realpath）。
 *    理由：realpath 会把 8.3 短路径（Windows 的 `C:\Users\ADMINI~1\...`）展开成
 *    长路径（`C:\Users\Administrator\...`），拿它做 relative 会算出 `..\..\`，
 *    反而把本来就在工作区内的文件判成越界。
 *  - `src`：realpath 解析后的**安全复制源** —— 复制用它，
 *    保证判定之后软链被换掉也复制不到区外。
 */
export interface CaptureCandidate {
  relPath: string;
  src: string;
}

export interface CaptureState {
  manifest: CheckpointManifestEntry[];
  totalBytes: number;
}

/** 证据链目录只给当前用户读写（Windows 上是 no-op，POSIX 上收紧）；失败不阻断快照。 */
export async function ensureBlobRoot(blobRoot: string): Promise<void> {
  try {
    await mkdir(blobRoot, { recursive: true });
    await chmod(blobRoot, 0o700);
  } catch (err) {
    // 权限收紧失败不阻断快照；目录默认继承父级权限（C11 消 A：空 catch 补留痕）。
    console.debug('[checkpoint] 证据链目录权限收紧失败（不阻断）:', err instanceof Error ? err.message : String(err));
  }
}

/** 入库失败后的正文清理：清理失败不掩盖原始错误（C11 消 A：空 catch 补留痕）。 */
export async function removeBlobDir(blobDir: string): Promise<void> {
  try {
    await rm(blobDir, { recursive: true, force: true });
  } catch (err) {
    console.debug('[checkpoint] 快照正文目录清理失败（不掩盖原始错误）:', err instanceof Error ? err.message : String(err));
  }
}

/** 单个候选的落盘：凭证过滤 → 限额 → 复制 → 摘要 → 入清单（控制流与拆分前逐字一致）。 */
export async function storeCandidate(p: {
  candidate: CaptureCandidate; blobDir: string; id: string;
  skipped: Map<string, number>; state: CaptureState;
  limits: { maxFiles: number; maxBytes: number };
}): Promise<void> {
  const { candidate, blobDir, id, skipped, state, limits } = p;
  const relPath = candidate.relPath;
  const abs = candidate.src;

  // 防泄漏：凭证类文件不进快照（正文可能含密钥），也不进 diff。
  if (isCredentialPath(relPath)) {
    bump(skipped, 'credential');
    return;
  }

  // realpath 已经解析过（collectCandidates 里做过），这里拿到的是安全源路径：
  // 复制源用解析后的路径，判定后软链被换掉也复制不到区外。
  let size: number;
  try {
    size = (await stat(abs)).size;
  } catch {
    bump(skipped, 'unreadable');
    return;
  }

  // 限额：超出的文件跳过（不报错），并计入 skipped 原因。
  if (limits.maxFiles > 0 && state.manifest.length >= limits.maxFiles) {
    bump(skipped, 'maxFiles');
    return;
  }
  if (limits.maxBytes > 0 && state.totalBytes + size > limits.maxBytes) {
    bump(skipped, 'maxBytes');
    return;
  }

  const blobRel = `${id}/${relPath}`;
  const blobAbs = path.join(blobDir, ...relPath.split('/'));
  await mkdir(path.dirname(blobAbs), { recursive: true });
  try {
    await copyFile(abs, blobAbs);
  } catch {
    bump(skipped, 'unreadable');
    return;
  }

  // 摘要对**入库的正文**计算：blob 与 manifest 必然自洽。
  // 分块读，不把整个文件读进内存。
  const digest = await sha256File(blobAbs);
  const blobSize = (await stat(blobAbs)).size;
  state.manifest.push({ relPath, sha256: digest, size: blobSize, blobPath: blobRel });
  state.totalBytes += blobSize;
}

/** capture 收尾：白名单空集 → 不落库；否则落库并返回摘要（控制流与拆分前逐字一致）。 */
export async function recordCapture(p: {
  repo: CheckpointRepository;
  session: string;
  rootAbs: string;
  id: string;
  blobDir: string;
  skipped: Map<string, number>;
  opts: CaptureOptions;
  state: CaptureState;
}): Promise<CheckpointSummary> {
  const { repo, session, rootAbs, id, blobDir, skipped, opts, state } = p;
  const { manifest, totalBytes } = state;

  // 白名单模式下若一个都没拍到，不落空记录（避免列表里堆空快照）。
  // 全量模式下拍到 0 个是合法快照（「空工作区也是一个快照」），照常落库。
  const whitelistMode = opts.files !== undefined;
  if (whitelistMode && manifest.length === 0) {
    await rm(blobDir, { recursive: true, force: true });
    return {
      id: '',
      sessionId: session,
      label: buildLabel(opts.label, skipped),
      fileCount: 0,
      totalBytes: 0,
      createdAt: Date.now(),
      created: false,
      ...(skipped.size > 0 ? { skipped: skippedReport(skipped) } : {}),
    };
  }

  const createdAt = Date.now();
  const label = buildLabel(opts.label, skipped);
  repo.insert({
    id,
    sessionId: session,
    label,
    root: rootAbs,
    fileCount: manifest.length,
    totalBytes,
    manifestJson: JSON.stringify(manifest),
    createdAt,
    runId: opts.runId ?? null,
    step: opts.step ?? null,
    toolCallIds: opts.toolCallIds ?? [],
  });

  return {
    id,
    sessionId: session,
    label,
    fileCount: manifest.length,
    totalBytes,
    createdAt,
    created: true,
    ...(skipped.size > 0 ? { skipped: skippedReport(skipped) } : {}),
  };
}
