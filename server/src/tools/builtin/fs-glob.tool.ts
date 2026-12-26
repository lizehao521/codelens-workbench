/** fs.glob — sandboxed file pattern matching. */

import type { ToolDefinition } from '../../types/tool.js';
import path from 'node:path';
import { resolveInSandboxAsync } from './path-jail.js';
import { walkFiles, isOutsideSandboxRelative, type WalkFileResult } from './sandbox-walk.js';
import { checkGlobPatternSupport, globToRegExp } from './glob.js';

export const fsGlobTool: ToolDefinition = {
  name: 'fs.glob',
  wireName: 'fs_glob',
  displayName: '按模式查找文件',
  category: 'file',
  description:
    '在沙箱内按 glob 模式查找文件。支持 `*`（不跨分隔符）、`**`（任意深度）、`?`（单字符）。返回按路径排序的文件列表，自动跳过 node_modules/dist/coverage/.git，不跟随符号链接。',
  inputSchema: {
    type: 'object',
    properties: {
      pattern: { type: 'string', description: 'glob 模式，如 *.ts 或 **/*.ts', maxLength: 200 },
      path: { type: 'string', description: '搜索根目录（沙箱相对路径），缺省 "."', maxLength: 512 },
      maxResults: { type: 'number', description: '返回上限，默认 200，最大 1000', minimum: 1, maximum: 1000 },
    },
    required: ['pattern'],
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
    const pattern = args.pattern === undefined ? '' : String(args.pattern);
    if (!pattern) {
      return {
        ok: false,
        summary: 'pattern 不能为空',
        error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: 'pattern 不能为空', retryable: false },
      };
    }

    const maxResults = args.maxResults === undefined ? 200 : Number(args.maxResults);
    if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > 1000) {
      return {
        ok: false,
        summary: 'maxResults 必须是 1-1000 的整数',
        error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: 'maxResults 必须是 1-1000 的整数', retryable: false },
      };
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
    if (!stats.isDirectory()) {
      return {
        ok: false,
        summary: `${jail.sandboxRelative} 不是目录`,
        error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message: `${jail.sandboxRelative} 不是目录`, retryable: false },
      };
    }

    // F-10：先把「本匹配器不认识的语法」拦在编译正则之前。
    // 这类模式（字符类/花括号）会被 globToRegExp 转义成字面量，恒得 0 命中；
    // 若不拦，回执与「确实没有该文件」不可区分 —— 假阴性会被当成事实结论。
    const support = checkGlobPatternSupport(pattern);
    if (!support.ok) {
      return {
        ok: false,
        summary: `不支持的 glob 模式：${pattern}`,
        error: {
          code: 'TOOL_INVALID_ARGS',
          kind: 'invalid_args',
          message: `${support.reason}。${support.hint}`,
          retryable: false,
        },
      };
    }

    const regex = globToRegExp(pattern);
    const matches: string[] = [];
    let total = 0;
    let aborted = false; // 中止早退（2026-12-20）：超时后不再把整棵树走完，返回部分结果
    const depthState = { truncated: false };

    for await (const result of walkFiles(jail.absolutePath, ctx.sandboxRoot, { depthState, signal: ctx.signal })) {
      if (ctx.signal.aborted) { aborted = true; break; }
      // result is WalkFileResult with { file, skipped?, skipReason?, size? }
      // Skip files that were skipped (binary, size_exceeded)
      if (result.skipped) continue;

      const file = result.file;
      const absolute = result.absolutePath ?? path.join(ctx.sandboxRoot, file);
      // 匹配基准必须是「搜索根」（jail.absolutePath）：allowedDirs 场景下 sandboxRelative
      // 是相对授权目录的，而 walkFiles 产出的是相对沙箱根的路径，两者基准不同会错位。
      const matchPath = path.relative(jail.absolutePath, absolute).replace(/\\/g, '/');

      if (regex.test(matchPath)) {
        total++;
        if (matches.length < maxResults) {
          // 沙箱内的路径继续用沙箱相对路径；授权目录在沙箱外时返回绝对路径（带 ../ 的路径会被下游工具拒绝）。
          matches.push(isOutsideSandboxRelative(file) ? absolute : file);
        }
      }
    }

    if (ctx.signal.aborted) aborted = true; // walk 自己停了（生成器结束不会再进循环体）也算早退
    matches.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

    const depthTruncated = (pattern.includes('**') || pattern.includes('/')) && depthState.truncated;
    return {
      ok: true,
      summary: `glob "${pattern}" 命中 ${total} 个文件${matches.length < total ? `，返回前 ${matches.length} 个` : ''}${depthTruncated ? '，深度上限截断' : ''}${aborted ? '（已中止，返回部分结果）' : ''}`,
      data: {
        matches,
        total,
        truncated: matches.length < total || depthTruncated,
        depthTruncated,
        aborted,
      },
    };
  },
};/*
 * ── 测试运行备注（目的 / 运行方式 / 预期结果）────────────────────────────────
 * 1. 测试目的：钉住 fs.glob 的**三类**回执可区分性 ——
 *    (a) 语法不在支持面（`[d-l]*`、`{a,b}.ts`）→ `ok:false` + `invalid_args` + `retryable:false`，
 *        且 message 必须点明「会被当字面量、结果恒为 0 命中」这一后果；
 *    (b) 语法合法但确实没有匹配 → `ok:true` + `total:0`（真阴性，不得报错）；
 *    (c) 合法模式 → 命中数、排序、`truncated` 标志三者与 `maxResults` 的截断语义一致。
 * 2. 运行方式（仓库根）：
 *      test.run(file="tests/self-upgrade/fs-glob.test.ts", root="server")   # 既有判据回归面
 *    手工实证（不依赖 server 进程，直接跑源码）：
 *      cd server && node --experimental-strip-types --input-type=module \
 *        -e "const m = await import('./src/tools/builtin/glob.ts'); \
 *            console.log(JSON.stringify(m.checkGlobPatternSupport('[d-l]*')));"
 * 3. 预期结果：
 *    - `[d-l]*` → `{"ok":false,"reason":"不支持字符类 ...","hint":"..."}`；
 *    - 既有回归面 `tests/self-upgrade/fs-glob.test.ts` **28/28 全绿**（本轮实跑，见 RSI-REVIEW-LOG-NEW7.md 阶段 5）；
 *    - `tsc --noEmit` 0 错误（新增导出被工具层与判据双向引用，签名漂移会编译失败）。
 * 4. 反向校验（防止判据变成装饰）：把 `checkGlobPatternSupport` 的 `[` 分支改成恒 `ok:true`，
 *    上面第 1(a) 条断言必须转红 —— 红了才说明判据钉的是行为，不是注释。
 */