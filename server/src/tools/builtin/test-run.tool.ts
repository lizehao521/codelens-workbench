/**
 * test.run — 跑单个测试文件，返回通过/失败详情。
 *
 * ── 本工具的测试备注（目的 / 运行方式 / 预期结果）───────────────
 * 1. 测试目的：验证「指定一个 tests/ 下的 .test.ts，工具能给出可判读的回执」——
 *    成功时带 total/passed/failed 与失败详情；失败但仍跑完时 ok=false 且 failed>0
 *    （区分「跑完了但红了」与「压根没跑起来」）；参数非法时 ok=false + kind='invalid_args'。
 * 2. 证据门（NEW8 增补）：total=0（空文件/收集失败）或 passed=0（全 skip）必须
 *    ok=false + code='NO_TESTS_COLLECTED'；退出码≠0 而报告 0 失败必须 code='TEST_EXIT_NONZERO'。
 *    历史缺陷：`failed===0` 即报「全部通过：0/0」，模型据此宣称「测试通过」。
 * 3. 运行方式：`test.run`（本工具）传 file + 可选 root；等价命令行
 *    `cd server && node node_modules/vitest/vitest.mjs run tests/<path>`（不依赖 npx）。
 *    回归入口：`server/tests/tools/test-run.smoke.test.ts`；本工具自身的红线用例是人所有的
 *    `tests/self-upgrade/`，新增用例需人工 promote（D4）。
 * 4. 预期结果：smoke 套件全绿；对已知红的文件应返回 failed>0 而不是 ok=false；
 *    对不存在的文件应返回 kind='invalid_args'（不回退成 internal）；0/0 用例必须红。
 * 5. 常见坑：临时目录与报告文件的清理在 finally 里做，清理失败不得覆盖主结果
 *    （所以下面 catch 里显式写「忽略」的原因，而不是空语句）；`--pool=forks` 的
 *    worker 子进程在 POSIX 上可能残留，spawn 必须 detached + killProcessTree 收尾。
 */

import { existsSync } from 'node:fs';
import { readFile, unlink, mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { resolveInSandboxAsync, resolveProjectRoot } from './path-jail.js';
import { buildCleanEnv } from './spawn-env.js';
import { killProcessTree } from './process-tree.js';
import type { ToolDefinition, ToolOutcome } from '../../types/tool.js';

/** vitest `--reporter=json` 输出里本工具实际读取的最小形状（单行声明以守住本文件 300 行上限）。 */
interface VitestAssertionResult { fullName?: string; title?: string; status?: string; failureMessages?: string[] }
interface VitestFileResult { assertionResults?: VitestAssertionResult[] }
interface VitestJsonReport { testResults?: VitestFileResult[] }

function extractAssertionMessage(failureMessages: string[]): string {
  for (const msg of failureMessages) {
    const lines = msg.split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (
        trimmed.includes('AssertionError') ||
        trimmed.startsWith('Error:') ||
        trimmed.startsWith('expect(') ||
        trimmed.includes('Expected:') ||
        trimmed.includes('Received:')
      ) {
        // 注意：这里是**正则字面量**，不是字符串模板 —— `\\s` 在字面量里表示「反斜杠 + s」，
        // 匹配不到任何空白。此前两处都是双重转义（`/\\s+/`、`/^[\\s]*[~^]/`），
        // 结果是清洗与 code-frame 过滤都成了死代码：断言消息不会被折叠成单行，
        // vitest 的 `   ~~~^` 定位行也照原样塞进回执。探针实测：
        //   /\\s+/.test('a b') = false ，/^\\s*[~^]/.test('   ~~~^') = false
        // 修成单转义后二者分别为 true / true。
        const cleaned = trimmed.replace(/\s+/g, ' ').slice(0, 400);
        if (!cleaned.includes('node_modules') && !/^\s*[~^]/.test(cleaned)) {
          return cleaned;
        }
      }
    }
  }
  // fallback: first non-empty line without node_modules/stack arrows
  for (const msg of failureMessages) {
    const firstLine = msg.split('\n')[0]?.trim() ?? '';
    if (firstLine && !firstLine.includes('node_modules') && !/^[~^]/.test(firstLine)) {
      return firstLine.slice(0, 400);
    }
  }
  return 'Test failed';
}

export const testRunTool: ToolDefinition = {
  name: 'test.run',
  wireName: 'test_run',
  displayName: '跑测试',
  category: 'compute',
  description: '跑指定的单个测试文件，返回通过/失败详情。可用 root 指定项目根（仓库不在沙箱内时必须传）。',
  inputSchema: {
    type: 'object',
    properties: {
      file: { type: 'string', description: '相对项目根的测试路径，tests/ 下且 .test.ts 结尾', maxLength: 512 },
      root: {
        type: 'string',
        description: '项目根（含 node_modules 与 vitest 配置的目录）。默认沙箱根；仓库不在沙箱内时必须传，且须是某个授权目录或它的上级。',
        maxLength: 512,
      },
      timeoutMs: { type: 'number', description: '超时毫秒，默认 60000，范围 1000..120000' },
    },
    required: ['file'],
    additionalProperties: false,
  },
  timeoutMs: 120000,
  risk: 'medium',
  approvalMode: 'none',
  source: 'builtin',
  idempotent: false,
  maxResultChars: 4000,
  enabled: () => true,
  handler: async (args, ctx): Promise<ToolOutcome> => {
    const file = String(args.file ?? '');
    const timeoutMs = Math.min(Math.max(Number(args.timeoutMs ?? 60000), 1000), 120000);

    // ⓪ 项目根：默认沙箱根；传了就必须是沙箱/授权目录/授权目录的上级。
    //
    // 这一条原来不存在，代价是：仓库在沙箱外时，vitest 只能从沙箱的
    // node_modules 起、cwd 也是沙箱，于是「跑测试」永远在一个空项目里跑，
    // 读不到报告就报 REPORT_READ_FAILED —— 被测对象从头到尾是错的。
    let projectRoot = ctx.sandboxRoot;
    const rootArg = String(args.root ?? '').trim();
    if (rootArg) {
      const rootJail = await resolveProjectRoot(ctx.sandboxRoot, rootArg, ctx.allowedDirs);
      if (!rootJail.ok) {
        return {
          ok: false,
          summary: rootJail.message,
          error: { code: 'TOOL_SECURITY_DENIED', kind: 'security', message: rootJail.message, retryable: false },
        };
      }
      projectRoot = rootJail.absolutePath;
    }

    // ① path-jail（相对项目根解析：传了 root 就以 root 为基准）
    const jail = await resolveInSandboxAsync(projectRoot, file, false, undefined, undefined);
    if (!jail.ok) {
      return {
        ok: false,
        summary: jail.message,
        error: { code: 'TOOL_SECURITY_DENIED', kind: 'security', message: jail.message, retryable: false },
      };
    }

    // ② format check：只接受 tests/ 下的 *.test.ts（.test.ts.bak 这类伪装必须拒绝）
    {
      const rel = jail.sandboxRelative.replace(/\\/g, '/');
      if (!rel.startsWith('tests/') || !rel.endsWith('.test.ts')) {
        return {
          ok: false,
          summary: '只接受 tests/ 下的 .test.ts',
          error: { code: 'UNSUPPORTED_TARGET', kind: 'invalid_args', message: '只接受 tests/ 下的 .test.ts' },
        };
      }
    }

    // ③ exists
    if (!existsSync(jail.absolutePath)) {
      return {
        ok: false,
        summary: '测试文件不存在',
        error: { code: 'NOT_FOUND', kind: 'not_found', message: '测试文件不存在' },
      };
    }

    // ④ vitest 必须来自**项目根**的依赖树。缺失时说清是「根传错了」而不是「报告读不到」。
    const vitestEntry = join(projectRoot, 'node_modules', 'vitest', 'vitest.mjs');
    if (!existsSync(vitestEntry)) {
      const msg = `项目根下没有 vitest：${vitestEntry}（若仓库不在沙箱内，请用 root 指定项目根，例如含 package.json 与 node_modules 的 server 目录）`;
      return {
        ok: false,
        summary: '项目根缺少 vitest 依赖',
        error: { code: 'VITEST_MISSING', kind: 'invalid_args', message: msg },
      };
    }

    // Prepare temp output file
    const tmpDir = await mkdtemp(join(tmpdir(), 'vitest-'));
    const outputFile = join(tmpDir, 'results.json');

    const child = spawn(process.execPath, [
      vitestEntry,
      'run',
      file,
      '--reporter=json',
      `--outputFile=${outputFile}`,
    ], {
      cwd: projectRoot,
      // CODELENS_TEST_RUN 是夹具武装标记：只让 test.run 拉起的 vitest 认 .mode-* marker，防并发 worker 互踩。
      env: { ...buildCleanEnv(), CODELENS_TEST_RUN: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      // 独立进程组：超时回收走 killProcessTree → `kill(-pid)`。没有 detached 时
      // `-pid` 指向一个不存在的组，必然 ESRCH，随后静默退化成只杀 vitest 主进程，
      // `--pool=forks` 的 worker 子进程可能残留（只在 POSIX 上复发）。
      detached: process.platform !== 'win32',
    });

    let timedOut = false;
    /** 退出码是「有没有跑成功」的第一手证据：报告可以被半途写出，退出码不会。 */
    let exitCode: number | null = null;
    const timeoutHandle = setTimeout(() => {
      timedOut = true;
      killProcessTree(child.pid!);
    }, timeoutMs);

    try {
      await new Promise<void>((resolve, reject) => {
        child.on('error', reject);
        child.on('exit', (code, signal) => {
          clearTimeout(timeoutHandle);
          if (timedOut) {
            return reject(new Error('TEST_TIMEOUT'));
          }
          if (signal === 'SIGKILL' || signal === 'SIGTERM') {
            return reject(new Error('TEST_TIMEOUT'));
          }
          exitCode = code;
          resolve();
        });
      });
    } catch (err) {
      if (timedOut || (err instanceof Error && err.message === 'TEST_TIMEOUT')) {
        return {
          ok: false,
          summary: '测试超时',
          error: { code: 'TEST_TIMEOUT', kind: 'timeout', message: '测试超时' },
        };
      }
      throw err;
    }

    // Read results
    let report: VitestJsonReport | null;
    try {
      const content = await readFile(outputFile, 'utf8');
      report = JSON.parse(content) as VitestJsonReport | null;
    } catch {
      return {
        ok: false,
        summary: '无法读取测试报告',
        error: { code: 'REPORT_READ_FAILED', kind: 'internal', message: '无法读取测试报告' },
      };
    } finally {
      try { await unlink(outputFile); } catch (err) { console.debug('[test-run] 临时报告清理失败（不影响判读）:', err instanceof Error ? err.message : String(err)); }
      try { await unlink(tmpDir); } catch (err) { console.debug('[test-run] 临时目录清理失败（不影响判读）:', err instanceof Error ? err.message : String(err)); }
    }

    const testResults = report?.testResults ?? [];
    let total = 0, passed = 0, failed = 0, skipped = 0;
    const failures: Array<{ name: string; message: string }> = [];

    for (const suite of testResults) {
      for (const assertion of suite.assertionResults ?? []) {
        total++;
        if (assertion.status === 'passed') {
          passed++;
        } else if (assertion.status === 'failed') {
          failed++;
          failures.push({
            name: assertion.fullName ?? assertion.title ?? 'unknown',
            message: extractAssertionMessage(assertion.failureMessages ?? []),
          });
        } else {
          // skip/todo 既不是通过也不是失败：只计数，绝不计入 passed（否则「全 skip」会假绿）。
          skipped++;
        }
      }
    }

    // 证据门：0 条用例（空文件 / 收集失败）或 0 条真正通过（全 skip）都不是「通过」。
    // 历史缺陷：`failed === 0` 即报「全部通过：0/0」，模型据此宣称「测试通过」，系统无从反驳。
    if (total === 0 || passed === 0) {
      return {
        ok: false,
        summary:
          total === 0
            ? '未收集到任何用例（0/0）：无证据不等于通过'
            : `没有用例真正通过（passed=0 / total=${total}，skipped=${skipped}）`,
        error: {
          code: 'NO_TESTS_COLLECTED',
          kind: 'internal',
          message: '没有可判读的通过证据：空文件 / 全 skip / 用例收集失败，请检查测试文件',
          retryable: false,
        },
        data: { total, passed, failed, skipped, failures: [] },
      };
    }
    if (failed === 0 && exitCode === 0) {
      return {
        ok: true,
        summary: `全部通过：${passed}/${total}${skipped > 0 ? `（skip ${skipped}）` : ''}`,
        data: { total, passed, failed, skipped, failures: [] },
      };
    }
    if (failed === 0) {
      // 报告说 0 条失败、退出码却不是 0：以退出码为准（报告可能被半途写出）。
      return {
        ok: false,
        summary: `vitest 退出码 ${exitCode ?? 'signal'}，但报告里 0 条失败：退出码与报告冲突，按未通过处理`,
        error: { code: 'TEST_EXIT_NONZERO', kind: 'internal', message: `退出码 ${exitCode ?? 'signal'}` },
        data: { total, passed, failed, skipped, failures: [] },
      };
    }

    return {
      ok: false,
      summary: `失败 ${failed}/${total}`,
      error: { code: 'TEST_FAILED', kind: 'invalid_args', message: `失败 ${failed}/${total}` },
      data: { total, passed, failed, skipped, failures },
    };
  },
};