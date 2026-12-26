/** fs.list — sandboxed directory listing (non-recursive by default). */

import { opendir, stat } from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import type { ToolDefinition } from '../../types/tool.js';
import { resolveInSandboxAsync } from './path-jail.js';

type ListEntry = { name: string; type: 'file' | 'dir' | 'other'; sizeBytes: number | null };
type ListQueueItem = { dir: string; prefix: string; depth: number };
interface ListWalkState { entries: ListEntry[]; queue: ListQueueItem[]; complete: boolean; aborted: boolean }

/** stat 包装：失败返回 null（与 try/catch 返回 NOT_FOUND 语义一致）。 */
async function statOrNull(abs: string): Promise<Awaited<ReturnType<typeof stat>> | null> {
  try {
    return await stat(abs);
  } catch {
    return null;
  }
}

/** 处理单个 dirent：软链只登记 other（绝不跟进）；普通项 stat 后登记，目录按深度上限入队。 */
async function registerListEntry(
  item: ListQueueItem, entry: Dirent, state: ListWalkState, opts: { recursive: boolean },
): Promise<void> {
  const name = item.prefix ? `${item.prefix}/${entry.name}` : entry.name;
  // 软链只报「有这个东西」，绝不跟进去：跟进去会泄露沙箱外目标的
  // sizeBytes / 目录内子条目（sizeBytes 恒 null，type 恒 other）。
  if (entry.isSymbolicLink()) {
    state.entries.push({ name, type: 'other', sizeBytes: null });
    return;
  }
  const abs = `${item.dir}/${entry.name}`;
  try {
    const s = await stat(abs);
    state.entries.push({
      name,
      type: s.isDirectory() ? 'dir' : s.isFile() ? 'file' : 'other',
      sizeBytes: s.isFile() ? s.size : null,
    });
    if (s.isDirectory() && opts.recursive) {
      if (item.depth < 6) {
        state.queue.push({ dir: abs, prefix: name, depth: item.depth + 1 });
      } else {
        // 达到递归深度硬上限，更深目录无法展开：必须显式标记结果不完整，
        // 否则深层条目被静默丢弃，调用方会误以为列表完整（complete=true）。
        state.complete = false;
      }
    }
  } catch {
    state.entries.push({ name, type: 'other', sizeBytes: null });
  }
}

/** 读一个目录并逐条登记（BFS 队列由 state 承载）；中止/满额/IO 失败都只标记不抛出。 */
async function scanOneDirectory(
  item: ListQueueItem, state: ListWalkState, opts: { maxEntries: number; recursive: boolean; signal: AbortSignal },
): Promise<void> {
  let dirHandle;
  try {
    dirHandle = await opendir(item.dir);
  } catch {
    return;
  }
  try {
    // 用 opendir 逐条读取而不是 readdir 一次性返回整个数组：百万级条目目录
    // 会在 maxEntries 生效前先被 readdir 装进内存（与 fs.read 同因）。
    for await (const entry of dirHandle) {
      if (opts.signal.aborted) { state.aborted = true; state.complete = false; break; }
      if (state.entries.length >= opts.maxEntries) {
        state.complete = false;
        break;
      }
      await registerListEntry(item, entry, state, opts);
    }
  } catch {
    // 迭代中途 IO 失败（权限/设备错误）不应让整个列表失败：标记不完整，
    // 已读到的条目仍然返回。
    state.complete = false;
  } finally {
    await dirHandle.close().catch((err) => {
      // 关闭失败具名留痕（不改变返回语义）：日志不含敏感值，仅错误摘要。
      console.debug('[fs.list] 目录句柄关闭失败:', err instanceof Error ? err.message : String(err));
    });
  }
}

export const fsListTool: ToolDefinition = {
  name: 'fs.list',
  wireName: 'fs_list',
  displayName: '浏览目录',
  category: 'file',
  description: '列出沙箱内目录内容（名称/类型/大小）。recursive=true 时递归（默认关），maxEntries 上限默认 200。路径可以是沙箱相对路径（按沙箱根解析）或授权目录内的绝对路径。',
  inputSchema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '沙箱相对路径，缺省 "."', maxLength: 512 },
      recursive: { type: 'boolean', description: '是否递归，缺省 false' },
      maxEntries: { type: 'number', description: '返回条目上限，默认 200，最大 1000', minimum: 1, maximum: 1000 },
    },
    additionalProperties: false,
  },
  timeoutMs: 15000,
  risk: 'low',
  approvalMode: 'none',
  source: 'builtin',
  idempotent: true,
  maxResultChars: 4000,
  enabled: () => true,
  handler: async (args, ctx) => {
    const jail = await resolveInSandboxAsync(ctx.sandboxRoot, String(args.path ?? '.'), false, undefined, ctx.allowedDirs);
    if (!jail.ok) {
      return {
        ok: false,
        summary: jail.message,
        error: { code: 'TOOL_SECURITY_DENIED', kind: 'security', message: jail.message, retryable: false },
      };
    }
    const maxEntries = args.maxEntries === undefined ? 200 : Number(args.maxEntries);
    if (!Number.isInteger(maxEntries) || maxEntries < 1 || maxEntries > 1000) {
      return {
        ok: false,
        summary: 'maxEntries 必须是 1-1000 的整数',
        error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: 'maxEntries 必须是 1-1000 的整数' },
      };
    }

    const stats = await statOrNull(jail.absolutePath);
    if (!stats) {
      return {
        ok: false,
        summary: `目录不存在：${jail.sandboxRelative}`,
        error: {
          code: 'TOOL_NOT_FOUND',
          kind: 'not_found',
          message: `沙箱内不存在 ${jail.sandboxRelative}`,
          retryable: false,
        },
      };
    }
    if (!stats.isDirectory()) {
      return {
        ok: false,
        summary: `${jail.sandboxRelative} 不是目录`,
        error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: `${jail.sandboxRelative} 不是目录` },
      };
    }

    ctx.reportProgress('listing', `浏览 ${jail.sandboxRelative}`);
    // BFS（逐层）而不是 DFS：DFS 会先把第一棵子树钻到底，一个大目录就能把
    // maxEntries 配额吃光，当前层的文件（含软链）根本排不上。列表语义天然
    // 是「先看到有什么」，更深的内容按层展开才对。
    const state: ListWalkState = {
      entries: [],
      queue: [{ dir: jail.absolutePath, prefix: '', depth: 0 }],
      complete: true,
      aborted: false,
    };
    while (state.queue.length > 0) {
      if (ctx.signal.aborted) { state.aborted = true; state.complete = false; break; } // 中止早退（2026-12-20）：不再逐层展开
      if (state.entries.length >= maxEntries) {
        state.complete = false;
        break;
      }
      const item = state.queue.shift();
      if (!item) break; // 队列已判非空；守卫替代 `!`（语义不变）
      await scanOneDirectory(item, state, { maxEntries, recursive: args.recursive === true, signal: ctx.signal });
    }

    return {
      ok: true,
      summary: `${jail.sandboxRelative}：${state.entries.length} 项${state.complete ? '' : state.aborted ? '（已中止，返回部分结果）' : '（已达上限）'}`,
      data: { kind: 'directory', path: jail.sandboxRelative, entries: state.entries, complete: state.complete, aborted: state.aborted },
    };
  },
};
