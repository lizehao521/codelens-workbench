/** fs.write — sandboxed create/overwrite/append/rename/delete/replace/purge. */
import { existsSync, statSync } from 'node:fs';
import { appendFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ToolDefinition, ToolOutcome } from '../../types/tool.js';
import { gateWriteCall, gateRejectionOutcome, writeScopeFor } from '../../services/agent/write-guard.js';
import { resolveInSandboxAsync } from './path-jail.js';
import { scanReplace } from './fs-replace-scan.js';

const MAX_CONTENT_CHARS = 2_000_000;
/** replace 需要整文件读入 + 重写：超过该大小的文件直接拒绝，避免 OOM。 */
const MAX_REPLACE_FILE_BYTES = 16 * 1024 * 1024;
const OPERATIONS = ['create', 'overwrite', 'append', 'rename', 'delete', 'purge', 'replace'] as const;

/** `fs.write` 碰到 git 执行面时的统一建议。 */
const GIT_SURFACE_SUGGESTION =
  '请用 sys.exec 的 git config（本地作用域）修改仓库配置；hooks 目录不允许直接写入';
const NEXT_ACTION = { // 失败时给模型的下一步
  operation: '从 create/overwrite/append/rename/delete/purge/replace 中选择一个；新建用 create，改已有文件用 overwrite 或 replace。', path: '改用沙箱相对路径（例如 src/app.ts），或使用已在「沙箱权限」中授权的目录内绝对路径。', exists: '改用 overwrite 覆盖，或 append 追加；只改局部请用 replace。', contentTooLarge: '把内容拆成多次 create/append，或先用 replace 改局部；单次上限 2,000,000 字符。', replaceMissing: '先用 fs.read 确认 path 是否存在，再决定 create 还是 overwrite。', missing: '确认 path 拼写与大小写；目标不存在时先用 create/overwrite 创建。', replaceTextTooLarge: '缩小 oldText/newText，或拆成多次 replace；单段上限 200,000 字符。', noop: '修改 newText 后再调用；若本来就不需要改动，跳过这次工具调用。', emptyOld: '提供文件中真实存在的一段非空文本作为 oldText，可先用 fs.read 复制原文。', noMatch: '先用 fs.read 查看原文（含缩进/换行），再复制一段唯一片段；CRLF 会自动归一化。', ambiguous: '给 oldText 增加上下文使其只命中一处；已给出命中 line/col，可据此选取更长的唯一片段。', renameMissing: 'rename 必须同时提供 newPath，且目标路径要在沙箱或授权目录内。', sourceMissing: '确认源 path 拼写；源文件不存在时先用 create 创建。', purgeMissing: '确认目录存在；purge 只清空目录内容，不会创建目录。', purgeNotDir: 'purge 只适用于目录；删除普通文件请用 delete。', deleteMissing: '确认 path 拼写；目标已经不存在时无需再删除。', deleteDir: '传 recursive: true 删除整个目录；只想清空内容请用 purge。',
};

/**
 * `.git` 执行面：hooks 与 config 可配置成命令执行，直接拒绝。
 * 用路径段判定，避免误伤 .gitignore/.gitattributes/.github。
 */
export function gitExecutableSurfaceRejection(absolutePath: string): string | null {
  const segments = path
    .resolve(absolutePath)
    .split(/[\\/]+/)
    .filter((segment) => segment.length > 0)
    .map((segment) => segment.toLowerCase());
  for (let i = 0; i < segments.length; i += 1) {
    if (segments[i] !== '.git') continue;
    const next = segments[i + 1];
    if (next === 'hooks') return '禁止写入 git hooks 目录（可被任意 git 调用触发执行）';
    // 只精确匹配 `.git/config` 本身；`.git/config.bak`、`.git/configurations` 不算。
    if (next === 'config' && i + 2 === segments.length) {
      return '禁止直接改写 .git/config（其中的 alias / diff.external / core.pager 可被当作命令执行）';
    }
  }
  return null;
}

function gitSurfaceOutcome(message: string): ToolOutcome {
  return {
    ok: false,
    summary: message,
    error: {
      code: 'TOOL_SECURITY_DENIED',
      kind: 'security',
      message,
      suggestion: GIT_SURFACE_SUGGESTION,
      retryable: false,
    },
  };
}

export const fsWriteTool: ToolDefinition = {
  name: 'fs.write',
  wireName: 'fs_write',
  displayName: '写入文件',
  category: 'file',
  description:
    '在沙箱内写文件。operation：create（不存在才建）/overwrite（覆盖）/append（追加）/rename（移动到 newPath）/delete（删除）/purge（清空目录内容并保留空目录）/replace（精确替换一处 oldText 为 newText）。路径可以是沙箱相对路径（按沙箱根解析）或授权目录内的绝对路径。所有写入默认走审批（沙箱权限开启免审批时除外）；覆盖/删除/清空/rename 覆盖已存在目标风险最高，replace 会整文件读入且受 16MB 上限约束。',
  inputSchema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '沙箱相对路径', maxLength: 512 },
      operation: { type: 'string', enum: [...OPERATIONS], description: '操作类型，必填' },
      planItemId: { type: 'string', description: '本次写请求归属的计划条目 id（有活跃计划时必填且须匹配）', maxLength: 128 },
      content: { type: 'string', description: 'create/overwrite/append 的内容', maxLength: 2000000 },
      newPath: { type: 'string', description: 'rename 的目标相对路径', maxLength: 512 },
      oldText: { type: 'string', description: '要被替换的原文片段（必须在文件里恰好出现一次）', maxLength: 200000 },
      newText: { type: 'string', description: '替换成的新片段', maxLength: 200000 },
      recursive: { type: 'boolean', description: '删除目录时是否递归删除（目录删除必须为 true）' },
    },
    required: ['path', 'operation'],
    additionalProperties: false,
  },
  timeoutMs: 15000,
  risk: 'medium',
  approvalMode: 'soft',
  source: 'builtin',
  idempotent: false,
  maxResultChars: 2000,
  enabled: () => true,
  handler: async (args, ctx) => {
    const operation = String(args.operation ?? '');
    if (!OPERATIONS.includes(operation as (typeof OPERATIONS)[number])) {
      return {
        ok: false,
        summary: `operation 必须是 ${OPERATIONS.join('/')}`,
        error: {
          code: 'TOOL_INVALID_ARGS',
          kind: 'invalid_args',
          message: `operation 必须是 ${OPERATIONS.join('/')}`,
          suggestion: NEXT_ACTION.operation,
        },
      };
    }
    const gate = gateWriteCall({ occupancy: ctx.contextOccupancy, finishReason: ctx.finishReason, operation,
      ...(ctx.planWrite ? { admissionItems: ctx.planWrite.items, activeItemId: ctx.planWrite.activeItemId, planItemId: typeof args.planItemId === 'string' ? args.planItemId : null } : {}) });
    if (!gate.allowed) return gateRejectionOutcome(gate.reason);
    const jail = await resolveInSandboxAsync(ctx.sandboxRoot, String(args.path ?? ''), true, undefined, ctx.allowedDirs);
    if (!jail.ok) return {
      ok: false, summary: jail.message,
      error: { code: 'TOOL_SECURITY_DENIED', kind: 'security', message: jail.message, retryable: false, suggestion: NEXT_ACTION.path },
    };
    const targetExists = existsSync(jail.absolutePath);

    // 写范围锁（scope lock）：jail 已解析出相对沙箱根的路径，这里校验是否落在
    // 本次 run 声明的写前缀内。放在 gitSurface 具体路径拦截之前 —— 范围锁是准入层，
    // 先判「该不该写这个范围」再判「具体路径有没有坑」。
    if (ctx.writeScope) {
      const scope = writeScopeFor(jail.sandboxRelative, ctx.writeScope.allow);
      if (!scope.allowed) return gateRejectionOutcome(scope.reason);
    }

    // 根因侧拦截：`.git/hooks/*` 与 `.git/config` 是「配置即命令」的写入入口，
    // 任何 operation（写入/删除）都不允许碰它们。
    const gitSurface = gitExecutableSurfaceRejection(jail.absolutePath);
    if (gitSurface) return gitSurfaceOutcome(gitSurface);

    if (operation === 'create' && targetExists) {
      return {
        ok: false,
        summary: `目标已存在：${jail.sandboxRelative}（create 不覆盖，请用 overwrite）`,
        error: {
          code: 'TOOL_INVALID_ARGS',
          kind: 'invalid_args',
          message: `目标已存在：${jail.sandboxRelative}，create 不覆盖已有文件`,
          suggestion: NEXT_ACTION.exists,
        },
      };
    }

    if (operation === 'create' || operation === 'overwrite' || operation === 'append') {
      const content = String(args.content ?? '');
      if (content.length > MAX_CONTENT_CHARS) {
        return {
          ok: false,
          summary: `内容超过 ${MAX_CONTENT_CHARS} 字符上限`,
          error: {
            code: 'PAYLOAD_TOO_LARGE',
            kind: 'invalid_args',
            message: `内容超过 ${MAX_CONTENT_CHARS} 字符上限`,
            suggestion: NEXT_ACTION.contentTooLarge,
          },
        };
      }
      ctx.reportProgress('writing', `写入 ${jail.sandboxRelative}`);
      await mkdir(path.dirname(jail.absolutePath), { recursive: true });
      if (operation === 'append') await appendFile(jail.absolutePath, content, 'utf8');
      else await writeFile(jail.absolutePath, content, 'utf8');
      const size = (await stat(jail.absolutePath)).size;
      return {
        ok: true,
        summary: `已${operation === 'create' ? '创建' : operation === 'overwrite' ? '覆盖写入' : '追加'} ${jail.sandboxRelative}（${size} 字节）`,
        data: { path: jail.sandboxRelative, operation, sizeBytes: size },
      };
    }

    if (operation === 'replace') {
      // 精确替换：只允许恰好命中一处，其余字节保持不变。
      if (!targetExists) {
        return {
          ok: false,
          summary: `目标不存在：${jail.sandboxRelative}`,
          error: { code: 'TOOL_NOT_FOUND', kind: 'not_found', message: `目标不存在：${jail.sandboxRelative}`, suggestion: NEXT_ACTION.missing },
        };
      }
      const oldText = String(args.oldText ?? '');
      const newText = String(args.newText ?? '');
      if (oldText.length > 200000 || newText.length > 200000) {
        return {
          ok: false,
          summary: 'oldText/newText 超过 200000 字符上限',
          error: { code: 'PAYLOAD_TOO_LARGE', kind: 'invalid_args', message: 'oldText/newText 超过 200000 字符上限', suggestion: NEXT_ACTION.replaceTextTooLarge },
        };
      }
      if (oldText === newText) {
        return {
          ok: false,
          summary: 'oldText 与 newText 相同，空操作',
          error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: 'oldText 与 newText 相同，未发生任何修改', suggestion: NEXT_ACTION.noop },
        };
      }
      // 空 oldText 必须当场拒，且要在读文件之前：下面用 indexOf 找全部命中、
      // 命中后从 hit+needle.length 继续；needle 为空串时 from 永远不前进（死循环）。
      // 放到 readFile 之后还会让一次注定失败的调用先整文件读入内存。
      if (oldText.length === 0) {
        return {
          ok: false,
          summary: 'oldText 不能为空',
          error: {
            code: 'TOOL_INVALID_ARGS',
            kind: 'invalid_args',
            message: 'oldText 不能为空：空串会匹配任意位置且无法前进，替换无意义',
            suggestion: NEXT_ACTION.emptyOld,
          },
        };
      }
      // replace 需整文件读入：先判存在与大小，避免 ENOENT 抛出与 OOM（同 fs.read 口径）。
      if (!targetExists) return { ok: false, summary: `目标不存在：${jail.sandboxRelative}`, error: { code: 'TOOL_NOT_FOUND', kind: 'not_found', message: 'replace 目标不存在', suggestion: NEXT_ACTION.replaceMissing } };
      const targetStats = await stat(jail.absolutePath);
      if (targetStats.size > MAX_REPLACE_FILE_BYTES) {
        return {
          ok: false,
          summary: `文件过大（${targetStats.size} 字节），replace 会整文件读入内存`,
          error: {
            code: 'TOOL_TOO_LARGE',
            kind: 'invalid_args',
            message: `文件超过 ${MAX_REPLACE_FILE_BYTES} 字节，无法安全执行整文件替换；请改用更小的文件或分段操作`,
            suggestion: NEXT_ACTION.contentTooLarge,
          },
        };
      }
      const original = await readFile(jail.absolutePath, 'utf8');
      // 命中扫描已抽到纯函数模块（fs-replace-scan.ts）：原样命中优先、0 命中才做
      // CRLF/LF 归一化兜底、多形态命中视为歧义；行/列定位用行首偏移 + 二分，
      // 避免大文件高频命中的 O(n×hits)。空 oldText 在工具层已先拒，模块内再兜底。
      const { count, index, matches, needle: chosenNeedle, ambiguous } = scanReplace(original, oldText);
      if (count === 0) return {
        ok: false, summary: `未在 ${jail.sandboxRelative} 中找到匹配片段`,
        error: { code: 'REPLACE_NO_MATCH', kind: 'invalid_args', message: 'oldText 在文件中未命中任何位置', suggestion: NEXT_ACTION.noMatch },
      };
      if (count > 1 || ambiguous) return {
        ok: false, summary: `oldText 在 ${jail.sandboxRelative} 中${ambiguous ? '存在 CRLF/LF 两种形态（位置不唯一）' : `命中 ${count} 处`}，请提供更长上下文`,
        error: { code: 'REPLACE_AMBIGUOUS', kind: 'invalid_args', message: ambiguous ? `oldText 存在 CRLF/LF 两种形态且共命中 ${count} 处，拒绝模糊替换` : `oldText 命中 ${count} 处（${matches.map(m => `line ${m.line}, col ${m.col}`).join('; ')}），拒绝模糊替换`, suggestion: NEXT_ACTION.ambiguous },
        // matches 是既有契约（命中次数），位置信息必须另开键，不改既有字段含义与类型。
        data: { matches: count, matchLocations: matches },
      };
      // 恰好命中 1 处：前段 + newText + 后段，其余字节原样保留。
      const replacement = chosenNeedle.includes('\r\n') ? newText.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n') : newText.replace(/\r\n/g, '\n');
      const next = original.slice(0, index) + replacement + original.slice(index + chosenNeedle.length);
      ctx.reportProgress('writing', `替换 ${jail.sandboxRelative}`);
      await mkdir(path.dirname(jail.absolutePath), { recursive: true });
      await writeFile(jail.absolutePath, next, 'utf8');
      const size = (await stat(jail.absolutePath)).size;
      return {
        ok: true,
        summary: `已替换 ${jail.sandboxRelative} 中 1 处片段`,
        data: { path: jail.sandboxRelative, operation, replaced: 1, sizeBytes: size },
      };
    }

    if (operation === 'rename') {
      if (args.newPath === undefined) {
        return {
          ok: false,
          summary: 'rename 需要 newPath',
          error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: 'rename 需要 newPath 参数', suggestion: NEXT_ACTION.renameMissing },
        };
      }
      const newJail = await resolveInSandboxAsync(ctx.sandboxRoot, String(args.newPath), true, undefined, ctx.allowedDirs);
      if (!newJail.ok) {
        return {
          ok: false,
          summary: newJail.message,
          error: { code: 'TOOL_SECURITY_DENIED', kind: 'security', message: newJail.message, retryable: false, suggestion: NEXT_ACTION.path },
        };
      }
      // rename 的目标同样是写入：范围锁必须同时校验 newPath，否则可以把授权范围内的
      // 文件移动到范围外（scope=src/a，rename src/a/x → outside/x），凭空绕过写范围锁。
      if (ctx.writeScope) {
        const targetScope = writeScopeFor(newJail.sandboxRelative, ctx.writeScope.allow);
        if (!targetScope.allowed) return gateRejectionOutcome(targetScope.reason);
      }
      // rename 的目标同样不能落在 git 执行面上（否则「挪进 .git/hooks」就是绕过）。
      const newGitSurface = gitExecutableSurfaceRejection(newJail.absolutePath);
      if (newGitSurface) return gitSurfaceOutcome(newGitSurface);
      if (!targetExists) {
        return {
          ok: false,
          summary: `源文件不存在：${jail.sandboxRelative}`,
          error: { code: 'TOOL_NOT_FOUND', kind: 'not_found', message: `源文件不存在：${jail.sandboxRelative}`, suggestion: NEXT_ACTION.sourceMissing },
        };
      }
      await mkdir(path.dirname(newJail.absolutePath), { recursive: true });
      await rename(jail.absolutePath, newJail.absolutePath);
      return {
        ok: true,
        summary: `已重命名 ${jail.sandboxRelative} → ${newJail.sandboxRelative}`,
        data: { from: jail.sandboxRelative, to: newJail.sandboxRelative, operation },
      };
    }

    if (operation === 'purge') {
      // 清空目录内容但保留空目录本身：批量销毁，属于高危操作。
      // 沙箱根会被 path-jail 拒绝（forWrite 时根的相对路径为空），故 purge 根不可达。
      if (!targetExists) {
        return {
          ok: false,
          summary: `目标不存在：${jail.sandboxRelative}`,
          error: { code: 'TOOL_NOT_FOUND', kind: 'not_found', message: `目标不存在：${jail.sandboxRelative}`, suggestion: NEXT_ACTION.missing },
        };
      }
      if (!statSync(jail.absolutePath).isDirectory()) {
        return {
          ok: false,
          summary: `purge 仅适用于目录：${jail.sandboxRelative}`,
          error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: 'purge 仅适用于目录', suggestion: NEXT_ACTION.purgeNotDir },
        };
      }
      ctx.reportProgress('writing', `清空 ${jail.sandboxRelative}`);
      // 删除目录本身（含全部内容）后重建空目录，达到「清空内容、保留目录」效果。
      await rm(jail.absolutePath, { recursive: true });
      await mkdir(jail.absolutePath, { recursive: true });
      return {
        ok: true,
        summary: `已清空 ${jail.sandboxRelative}`,
        data: { path: jail.sandboxRelative, operation },
      };
    }

    // delete
    if (!targetExists) {
      return {
        ok: false,
        summary: `目标不存在：${jail.sandboxRelative}`,
        error: { code: 'TOOL_NOT_FOUND', kind: 'not_found', message: `目标不存在：${jail.sandboxRelative}`, suggestion: NEXT_ACTION.missing },
      };
    }
    const isDirectory = statSync(jail.absolutePath).isDirectory();
    const recursive = args.recursive === true;
    if (isDirectory && !recursive) {
      return {
        ok: false,
        summary: `目标是目录，删除需指定 recursive=true：${jail.sandboxRelative}`,
        error: {
          code: 'TOOL_INVALID_ARGS',
          kind: 'invalid_args',
          message: '删除目录必须指定 recursive=true',
          suggestion: NEXT_ACTION.deleteDir,
        },
      };
    }
    await rm(jail.absolutePath, { recursive });
    return {
      ok: true,
      summary: `已删除 ${jail.sandboxRelative}`,
      data: { path: jail.sandboxRelative, operation },
    };
  },
};

/** Exported for tests: read a file back inside the sandbox (used by executor recall). */
export async function readSandboxFile(sandboxRoot: string, rel: string, forWrite = false, allowedDirs?: string[]): Promise<Buffer> {
  const jail = await resolveInSandboxAsync(sandboxRoot, rel, forWrite, undefined, allowedDirs);
  if (!jail.ok) throw new Error(jail.message);
  return readFile(jail.absolutePath);
}