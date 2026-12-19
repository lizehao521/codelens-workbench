/** code.search — sandboxed content search across files. */

import type { ToolDefinition } from '../../types/tool.js';
import path from 'node:path';
import pLimit from 'p-limit';
import { resolveInSandboxAsync } from './path-jail.js';
import { walkFiles, DEFAULT_MAX_DEPTH, DEFAULT_MAX_FILE_SIZE, isBinaryFile, isOutsideSandboxRelative, type WalkSkipReason } from './sandbox-walk.js'; import { isAbsoluteCandidate } from './path-lexical.js';
import { checkGlobPatternSupport, globToRegExp } from './glob.js';
import { config } from '../../config/env.js';
import { checkRegexPattern } from '../../utils/regex-safety.js';
import { mergeFileHits, scanFileHits, type SearchHit } from './code-search.scan.js';

export const codeSearchTool: ToolDefinition = {
  name: 'code.search',
  wireName: 'code_search',
  displayName: '按内容查找代码',
  category: 'file',
  description:
    '在沙箱内按内容搜索文件。支持字面量匹配（默认大小写不敏感）与正则模式，可按文件名 glob 过滤。返回命中行的文件相对路径、行号与整行原文。自动跳过 node_modules/dist/coverage/.git、符号链接、二进制文件与超大文件。',
  inputSchema: {
    type: 'object',
    properties: {
      pattern: { type: 'string', description: '搜索模式（字面量或正则）', maxLength: 500 },
      path: { type: 'string', description: '搜索根目录（沙箱相对路径），缺省 "."', maxLength: 512 },
      caseSensitive: { type: 'boolean', description: '是否区分大小写，默认 false' },
      regex: { type: 'boolean', description: '是否按正则解释 pattern，默认 false' },
      glob: { type: 'string', description: '文件名 glob 过滤（basename），如 *.ts', maxLength: 200 },
      maxResults: { type: 'number', description: '返回上限，默认 50，最大 500', minimum: 1, maximum: 500 },
      maxFileSize: { type: 'number', description: '单文件最大字节数，默认 10MB（10485760），可配置', minimum: 1, maximum: 104857600 },
      maxDepth: { type: 'number', description: '最大遍历深度，默认 20，0 表示仅当前目录', minimum: 0, maximum: 64 },
      followSymlinks: { type: 'boolean', description: '是否跟随符号链接（默认 false，防逃逸）' },
    },
    required: ['pattern'],
    additionalProperties: false,
  },
  timeoutMs: 15000,
  risk: 'low',
  approvalMode: 'none',
  source: 'builtin',
  idempotent: true,
  maxResultChars: 8000,
  enabled: () => true,
  handler: async (args, ctx) => {
    const rawPattern = args.pattern === undefined ? '' : String(args.pattern);
    // 纯空白（trim 后为空）判为无效入参，防止空模式命中每一行；
    // 但首尾带空白且含实质内容时保留原样，支持检索缩进代码（2026-12-05 三方合并契约，wokebuddy d88e0f3）。
    if (!rawPattern.trim()) {
      return {
        ok: false,
        summary: 'pattern 不能为空',
        error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: 'pattern 不能为空', retryable: false },
      };
    }

    const pattern = rawPattern;

    const caseSensitive = args.caseSensitive === true;
    const regexMode = args.regex === true;
    const globPattern = args.glob === undefined ? '' : String(args.glob).trim();

    const maxResults = args.maxResults === undefined ? 50 : Number(args.maxResults);
    if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > 500) {
      return {
        ok: false,
        summary: 'maxResults 必须是 1-500 的整数',
        error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: 'maxResults 必须是 1-500 的整数', retryable: false },
      };
    }

    const maxFileSize = args.maxFileSize === undefined ? DEFAULT_MAX_FILE_SIZE : Number(args.maxFileSize);
    if (!Number.isInteger(maxFileSize) || maxFileSize < 1 || maxFileSize > 104857600) {
      return {
        ok: false,
        summary: 'maxFileSize 必须是 1-104857600 的整数',
        error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: 'maxFileSize 必须是 1-104857600 的整数', retryable: false },
      };
    }

    const maxDepth = args.maxDepth === undefined ? DEFAULT_MAX_DEPTH : Number(args.maxDepth);
    if (!Number.isInteger(maxDepth) || maxDepth < 0 || maxDepth > 64) {
      return {
        ok: false,
        summary: 'maxDepth 必须是 0-64 的整数',
        error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: 'maxDepth 必须是 0-64 的整数', retryable: false },
      };
    }

    const followSymlinks = args.followSymlinks === true;

    let searchRegex: RegExp;
    try {
      if (regexMode) {
        // 正则输入闸：必须在 `new RegExp` **之前**判定。同步逐行 .test() 一旦遇到
        // `(a+)+$` 这类嵌套无界量词，会把单线程进程（含 SSE 心跳/健康探针）一起卡死，
        // 执行器 30s 超时也救不了——事件循环被占满，超时回调排不上。
        const gate = checkRegexPattern(pattern);
        if (!gate.ok) {
          return {
            ok: false,
            summary: gate.reason,
            error: {
              code: 'TOOL_INVALID_ARGS',
              kind: 'invalid_args',
              message: gate.reason,
              suggestion: '改用字面量检索（regex:false），或把模式改写为不含嵌套量词的等价形式',
              retryable: false,
            },
          };
        }
        searchRegex = new RegExp(pattern, caseSensitive ? '' : 'i');
      } else {
        const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\x20');
        searchRegex = new RegExp(escaped, caseSensitive ? '' : 'i');
      }
    } catch {
      return {
        ok: false,
        summary: '非法正则表达式',
        error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: '非法正则表达式', retryable: false },
      };
    }

    let globRegex: RegExp | undefined;
    if (globPattern) {
      // F-10 闸下沉：与 fs.glob 同一判据，否则 `[d-l]*` 在这条入口静默 0 命中。
      const support = checkGlobPatternSupport(globPattern);
      if (!support.ok) {
        return { ok: false, summary: support.reason, error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: support.reason, suggestion: support.hint, retryable: false } };
      }
      try {
        globRegex = globToRegExp(globPattern);
      } catch {
        return { ok: false, summary: '非法 glob 模式', error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: '非法 glob 模式', retryable: false } };
      }
    }

    const rootPath = args.path === undefined ? '.' : String(args.path);
    const jail = await resolveInSandboxAsync(ctx.sandboxRoot, rootPath, false, undefined, ctx.allowedDirs);
    if (!jail.ok) {
      return {
        ok: false,
        summary: jail.message,
        error: { code: 'TOOL_SECURITY_DENIED', kind: 'security', message: jail.message, retryable: false },
      };
    }

    let stats;
    try {
      stats = await (await import('node:fs/promises')).stat(jail.absolutePath);
    } catch {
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
    if (!stats.isFile() && !stats.isDirectory()) {
      return {
        ok: false,
        summary: `${jail.sandboxRelative} 既不是文件也不是目录`,
        error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: `${jail.sandboxRelative} 既不是文件也不是目录`, retryable: false },
      };
    }

    const skipped: Array<{ file: string; reason: WalkSkipReason; size: number; error?: string }> = [];
    /** 每文件独立收集，归并时按**文件路径**排序：命中顺序不随并发完成顺序漂移（见 code-search.scan.ts）。 */
    const perFileHits: Array<{ file: string; hits: SearchHit[] }> = [];
    let total = 0;
    let filesScanned = 0;
    // 中止早退（2026-12-20）：超时后 handler 若还在跑，walk/读盘必须停 —— 否则「已超时」的第一遍继续扫盘、
    // 重试又开一遍（本次事故里 fs 长尾的助燃剂）。aborted 随部分结果一并回执。
    let aborted = false;
    // 并发 walk 的深度截断状态必须是本次调用局部的；模块级全局位会被并发工具调用互相覆盖。
    const depthState = { truncated: false };

    const { readFile, stat } = await import('node:fs/promises');

    // 单文件匹配（遍历/单文件两条路径共用），命中的行号/原文结构由 scan.ts 统一。
    const scanContent = (file: string, content: string): SearchHit[] => {
      const result = scanFileHits(file, content, searchRegex, maxResults);
      total += result.matched;
      return result.hits;
    };

    // 并发控制：并发数取**已校验的 config**（zod: int 1..16，默认 3）。旧实现直接
    // `Number(process.env.AGENT_MAX_CONCURRENT ?? 3)`：`'abc'` → NaN、`'0'` → 0，p-limit 的
    // `activeCount < concurrency` 恒 false，任务永不启动 → 静默挂起等超时（同 AUDIT-021）。
    const limit = pLimit(config.maxConcurrentAgents);

    // path 可以直接指向一个文件：只检索该文件，不再要求它必须是目录。
    if (stats.isFile()) {
      filesScanned++;
      // 绝对路径（allowedDirs）回显绝对路径：sandboxRelative 此时相对授权目录，会和沙箱内同名路径混淆。
      const singleDisplay = isAbsoluteCandidate(rootPath) ? jail.absolutePath : jail.sandboxRelative;
      try {
        if (stats.size <= maxFileSize) {
          // 二进制判定走 sandbox-walk 的单一实现（头部 512B 样本 + UTF-8 合法性优先）。
          // 这里曾另抄一份「高位字节占比 > 30%」的旧口径，于是同一仓里两条判定打架：
          // walk 侧修好之后，code.search 按单文件路径检索仍把中文注释源码判成二进制跳过。
          if (await isBinaryFile(jail.absolutePath)) {
            skipped.push({ file: singleDisplay, reason: 'binary', size: stats.size });
          } else {
            perFileHits.push({ file: singleDisplay, hits: scanContent(singleDisplay, await readFile(jail.absolutePath, 'utf8')) });
          }
        } else {
          skipped.push({ file: singleDisplay, reason: 'size_exceeded', size: stats.size });
        }
      } catch (error) {
        skipped.push({
          file: singleDisplay,
          reason: 'unreadable',
          size: stats.size,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    } else {
      const walker = walkFiles(jail.absolutePath, ctx.sandboxRoot, {
        glob: globRegex,
        maxDepth,
        maxFileSize,
        followSymlinks,
        skipBinaryAndLarge: true,
        depthState,
        signal: ctx.signal,
      });

      // Use p-limit for concurrent file reading
      const filePromises: Array<Promise<void>> = [];
      for await (const walkResult of walker) {
        if (ctx.signal.aborted) { aborted = true; break; }
        filesScanned++;
        const absoluteFile = walkResult.absolutePath ?? path.join(ctx.sandboxRoot, walkResult.file);
        // allowedDirs 在沙箱外时 walkResult.file 带 ../，下游不可用；统一回显绝对路径。
        const displayFile = isOutsideSandboxRelative(walkResult.file) ? absoluteFile : walkResult.file;

        if (walkResult.skipped) {
          skipped.push({ file: displayFile, reason: walkResult.skipReason!, size: walkResult.size! });
          continue;
        }

        // Limit concurrent file reads
        const promise = limit(async () => {
          if (ctx.signal.aborted) { aborted = true; return; } // 排队期间已中止：别再读盘
          try {
            // 与单文件分支同一判定源，避免两套口径漂移（见上）。
            if (await isBinaryFile(absoluteFile)) {
              skipped.push({ file: displayFile, reason: 'binary', size: (await stat(absoluteFile)).size });
            } else {
              perFileHits.push({ file: displayFile, hits: scanContent(displayFile, await readFile(absoluteFile, 'utf8')) });
            }
          } catch (error) {
            skipped.push({
              file: displayFile,
              reason: 'unreadable',
              size: walkResult.size ?? 0,
              error: error instanceof Error ? error.message : String(error),
            });
          }
        });
        filePromises.push(promise);
      }

      // Wait for all file reads to complete
      await Promise.all(filePromises);
      if (ctx.signal.aborted) aborted = true; // walk 自己停了（生成器结束不会再进循环体）也算早退
    }

    // 归并：按文件路径稳定排序后再截断到 maxResults（同一条查询恒得同一输出）。
    const hits = mergeFileHits(perFileHits, maxResults);
    skipped.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));

    const depthTruncated = depthState.truncated;

    return {
      ok: true,
      summary: `code.search 命中 ${total} 处${hits.length < total ? `，返回前 ${hits.length} 处` : ''}${skipped.length > 0 ? `，跳过 ${skipped.length} 个文件` : ''}${aborted ? '（已中止，返回部分结果）' : ''}`,
      data: {
        hits,
        total,
        truncated: hits.length < total,
        filesScanned,
        skipped: skipped.length > 0 ? skipped : undefined,
        depthTruncated,
        aborted,
      },
    };
  },
};/*
 * ── 测试运行备注（RSI 审查 NEW6 增补）────────────────────────────────────────
 * 测试目的：1) 检索正确性（单文件/目录入口、`glob` 过滤、二进制与超限跳过、`maxResults` 截断与 `total` 一致）；
 *   2) 输入闸：`regex:true` 下的嵌套无界量词（`(a+)+$`）与超长模式必须在 `new RegExp` **之前**被拒；3) 可复现性。
 * 运行方式：`cd server && npx vitest run tests/self-upgrade/code-search.test.ts`（含 signal 早退用例）。
 * 预期结果：全绿（29+ 例）。回归要点：`config.maxConcurrentAgents` 取代裸 `process.env.AGENT_MAX_CONCURRENT`（`'0'`/`'abc'` → p-limit 永不启动任务）。
 */