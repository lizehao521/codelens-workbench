/**
 * Artifact service — P1-6 artifacts 面板的服务层。
 *
 * 数据来源：tool_results 表里 artifact_path 非空的行（executor 在结果超长时把
 * 全量序列化写进沙箱内 `.artifacts/<toolCallId>.json`，见 executor.service.ts:618-625）。
 *
 * 职责：
 *  - list(sessionId)：按会话列出 artifact 元数据（不含正文）；
 *  - get(sessionId, resultId)：取单条 artifact 的元数据 + 正文（读盘，jail 在 sandboxRoot 内）。
 *
 * 安全不变量：artifact_path 只是 DB 里的一个字符串，读盘前必须解析成绝对路径并
 * 校验仍在 sandboxRoot 内（防路径逃逸，与 fs 工具的 jail 同一口径）；读取大小设硬上限，
 * 防止异常大的 artifact 把进程拖死。
 */

import { constants as fsConstants } from 'node:fs';
import type { Stats } from 'node:fs';
import { open, realpath, stat } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import path from 'node:path';
import type { ToolResultRepository, ToolResultWithToolRow } from '../memory/tool-result.repository.js';

/** 单个 artifact 正文读取硬上限（20MB）：超过视为不可读，返回错误而不是 OOM。 */
export const MAX_ARTIFACT_READ_BYTES = 20 * 1024 * 1024;

export interface ArtifactSummary {
  id: string;
  toolCallId: string;
  callId: string;
  toolName: string;
  path: string;
  bytes: number;
  truncated: boolean;
  sha256: string | null;
  createdAt: number;
}

export interface ArtifactDetail extends ArtifactSummary {
  /**
   * 正文：**有损** UTF-8 解码的文本（非法字节序列以 U+FFFD 替换；不做二进制检测/标记）。
   *
   * R16-C4（P-11）：旧注释写「二进制/超大 artifact 不在本接口返回正文」与实现不符 ——
   * 除超大（> MAX_ARTIFACT_READ_BYTES → 413）外，任何文件都按 UTF-8 解码后返回。
   * 当前制品由 executor 写成 JSON（UTF-8 文本），故不另设二进制分支；若未来要返回
   * 二进制原件或 `binary` 标记，属响应契约扩展（需产品裁决，另立单）。
   */
  content: string;
  /** 正文实际读取的字节数（原始字节数，不是解码后的字符串长度；可能小于 bytes，若文件被外部修改）。 */
  contentBytes: number;
}

export class ArtifactNotFoundError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ArtifactNotFoundError';
  }
}

export class ArtifactPathEscapeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ArtifactPathEscapeError';
  }
}

export class ArtifactTooLargeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ArtifactTooLargeError';
  }
}

type ArtifactRow = ToolResultWithToolRow & { artifact_path: string };

function hasArtifact(row: ToolResultWithToolRow): row is ArtifactRow {
  return row.artifact_path !== null && row.artifact_path !== '';
}

function toSummary(row: ArtifactRow): ArtifactSummary {
  return {
    id: row.id,
    toolCallId: row.tool_call_id,
    callId: row.call_id,
    toolName: row.tool_name,
    path: row.artifact_path,
    bytes: row.bytes,
    truncated: row.truncated === 1,
    sha256: row.sha256,
    createdAt: row.created_at,
  };
}

/** 目录前缀是否包含该绝对路径（根自身算在内）。 */
function withinRoot(root: string, target: string): boolean {
  if (target === root) return true;
  // 根以分隔符结尾（POSIX `/` 或 Windows `C:\`）时不能再拼一个分隔符（`//` / `C:\\`），
  // 否则任何路径都会被误判为越界。
  const prefix = root.endsWith(path.sep) ? root : root + path.sep;
  return target.startsWith(prefix);
}

/**
 * R16-C5（P-09）：pre-stat 与 open 后 fstat 是否指向同一个文件（dev + ino 都比）。
 *
 * 为什么：`realpath` → `open` 之间有被换文件的窗口；fstat 只判类型/大小不会发现换了文件。
 * ino 为 0（部分文件系统不支持）时跳过 ino 比较，只比 dev —— 宁可不判也不误报。
 */
export function sameFileIdentity(
  pre: Pick<Stats, 'dev' | 'ino'>,
  post: Pick<Stats, 'dev' | 'ino'>,
): boolean {
  if (pre.dev !== post.dev) return false;
  if (pre.ino !== 0 && post.ino !== 0 && pre.ino !== post.ino) return false;
  return true;
}

/**
 * R16-C5（P-09）：打开 artifact 文件的统一入口。
 *
 * - POSIX：`O_RDONLY | O_NOFOLLOW` —— `abs` 已被 realpath 过；若 realpath 之后被换成符号链接
 *   （`.artifacts` 对 Agent 可写），open 直接 ELOOP，堵住「换链读沙箱外文件」的窗口。
 * - Windows：`fs.constants.O_NOFOLLOW` 为 null（不可用），退化为只读 `'r'`；此时靠
 *   `sameFileIdentity(preStat, fstat)` 兜底（换文件可发现，换链由平台语义另行约束）。
 */
export function openArtifactFile(abs: string): Promise<FileHandle> {
  const noFollow = fsConstants.O_NOFOLLOW;
  if (typeof noFollow === 'number' && noFollow > 0) {
    return open(abs, fsConstants.O_RDONLY | noFollow);
  }
  return open(abs, 'r');
}

/**
 * R15-C8（P-08）+ R16-C5（P-09）：stat 并拒绝非普通文件。
 * stat 只读元数据，不会像 `open` FIFO/设备文件那样阻塞；返回 pre-stat 供 open 后比对身份。
 */
async function statRegularArtifact(abs: string, displayPath: string): Promise<Stats> {
  try {
    const pre = await stat(abs);
    if (!pre.isFile()) {
      throw new ArtifactNotFoundError(`artifact 不是普通文件: ${displayPath}`);
    }
    return pre;
  } catch (err) {
    if (err instanceof ArtifactNotFoundError) throw err;
    throw new ArtifactNotFoundError(`artifact 文件不存在: ${displayPath}`, { cause: err });
  }
}

export class ArtifactService {
  constructor(
    private readonly toolResults: ToolResultRepository,
    private readonly sandboxRoot: string,
  ) {}

  /** 列出会话下所有已落盘 artifact（只含元数据，不读盘）。 */
  list(sessionId: string): ArtifactSummary[] {
    return this.toolResults
      .listBySession(sessionId)
      .filter(hasArtifact)
      .map(toSummary);
  }

  /**
   * 取单条 artifact 正文。路径逃逸 / 不存在 / 超大分别抛对应错误，
   * 由 controller 映射成 400 / 404 / 413。
   */
  async get(sessionId: string, resultId: string): Promise<ArtifactDetail> {
    const row = this.toolResults.getByIdInSession(resultId, sessionId);
    if (!row || !row.artifact_path) {
      throw new ArtifactNotFoundError(`artifact ${resultId} 不存在或不属于该会话`);
    }
    let abs: string;
    try {
      abs = await this.resolveWithinSandbox(row.artifact_path);
    } catch (err) {
      if (err instanceof ArtifactPathEscapeError) throw err;
      throw new ArtifactNotFoundError(`artifact 文件不存在: ${row.artifact_path}`, { cause: err });
    }

    // R15-C8（P-08）+ R16-C5（P-09）：先 stat 拒非普通文件（FIFO/设备文件 open('r') 会阻塞，
    // 沙箱内 Agent 可 mkfifo，端点无超时），再经 openArtifactFile 打开（POSIX 加 O_NOFOLLOW，
    // 堵住 realpath→open 的换链窗口），open 后以 fstat 为权威判大小/类型，并比对 pre-stat
    // 的 dev/ino（stat 与 open 之间被换成别的文件 → 404，不再把 B 的内容当 A 返回）。
    const preStat = await statRegularArtifact(abs, row.artifact_path);

    let handle;
    try {
      handle = await openArtifactFile(abs);
    } catch (err) {
      throw new ArtifactNotFoundError(`artifact 文件不存在: ${row.artifact_path}`, { cause: err });
    }

    let content: string;
    let contentBytes: number;
    try {
      const st = await handle.stat();
      if (!st.isFile()) {
        throw new ArtifactNotFoundError(`artifact 不是普通文件: ${row.artifact_path}`);
      }
      if (!sameFileIdentity(preStat, st)) {
        throw new ArtifactNotFoundError(`artifact 在读盘前被替换: ${row.artifact_path}`);
      }
      // 先按 fstat 判定大小再分配缓冲区：旧实现先 readFile 整文件，再检查
      // MAX_ARTIFACT_READ_BYTES，超大文件在检查前就已进内存，仍可能 OOM。
      if (st.size > MAX_ARTIFACT_READ_BYTES) {
        throw new ArtifactTooLargeError(
          `artifact 超过读取上限 ${MAX_ARTIFACT_READ_BYTES} 字节（实际 ${st.size}）`,
        );
      }
      const buf = Buffer.allocUnsafe(st.size);
      const { bytesRead } = await handle.read(buf, 0, st.size, 0);
      const actual = bytesRead === buf.length ? buf : buf.subarray(0, bytesRead);
      content = actual.toString('utf8');
      contentBytes = bytesRead;
    } catch (err) {
      if (err instanceof ArtifactTooLargeError || err instanceof ArtifactNotFoundError) throw err;
      throw new ArtifactNotFoundError(`artifact 文件不存在: ${row.artifact_path}`, { cause: err });
    } finally {
      await handle.close().catch(() => {});
    }
    const artifact: ArtifactRow = { ...row, artifact_path: row.artifact_path };
    return { ...toSummary(artifact), content, contentBytes };
  }

  /**
   * 把 DB 里的相对路径解析成沙箱内绝对路径；逃逸即抛 ArtifactPathEscapeError。
   * 词法检查之后再 realpath：`root/a -> /etc/passwd` 这类符号链接词法上仍在
   * 沙箱内，必须解析到最终目标才能判越界（与 fs.read 的 path-jail 同口径）。
   */
  private async resolveWithinSandbox(relPath: string): Promise<string> {
    const root = await realpath(path.resolve(this.sandboxRoot));
    const abs = path.resolve(root, relPath);
    if (!withinRoot(root, abs)) {
      throw new ArtifactPathEscapeError(`artifact 路径逃逸沙箱: ${relPath}`);
    }
    const real = await realpath(abs);
    if (!withinRoot(root, real)) {
      throw new ArtifactPathEscapeError(`artifact 符号链接逃逸沙箱: ${relPath}`);
    }
    return real;
  }
}
