/**
 * agent.verify 的回执/选择纯函数（行数棘轮：handler 只留编排，判定与文案在此）。
 *
 * 与 agent-verify.tool.ts 只有类型层依赖（import type，编译期擦除），不构成运行时循环依赖。
 * 行为与拆分前逐字一致：错误码 / summary 文案 / data 字段均未改（C15 消 B 侧复杂度与长函数）。
 */
import type { ToolOutcome } from '../../types/tool.js';
import type { VerifyCheckResult, VerifyEntry } from './agent-verify.tool.js';
import { formatVerifyFailure, packageNameOf, type VerifyPackage } from './verify-package-dir.js';

export interface VerifySummary {
  ok: boolean;
  passed: number;
  failed: number;
  skipped: number;
  total: number;
  failedChecks: string[];
  skippedChecks: string[];
}

/** package 参数非法（只接受 server / client / root）。 */
export function invalidPackageOutcome(pkg: string): ToolOutcome {
  return {
    ok: false,
    summary: `未知 package：${pkg}`,
    error: { code: 'INVALID_PACKAGE', kind: 'invalid_args', message: 'package 只能是 server / client / root' },
  };
}

/** 目标包没有 package.json。 */
export function packageNotFoundOutcome(pkg: string, pkgFile: string): ToolOutcome {
  return {
    ok: false,
    summary: `找不到 ${pkg} 的 package.json`,
    error: { code: 'PACKAGE_NOT_FOUND', kind: 'not_found', message: pkgFile },
  };
}

/** package.json 不是合法 JSON。 */
export function packageJsonInvalidOutcome(err: unknown): ToolOutcome {
  return {
    ok: false,
    summary: 'package.json 解析失败',
    error: {
      code: 'PACKAGE_JSON_INVALID',
      kind: 'invalid_args',
      message: err instanceof Error ? err.message : String(err),
    },
  };
}

/** verify 声明缺失/非法。 */
export function noVerifyPlanOutcome(planError: string): ToolOutcome {
  return {
    ok: false,
    summary: planError,
    error: {
      code: 'NO_VERIFY_PLAN',
      kind: 'invalid_args',
      message: planError,
      suggestion: '在 package.json 增加 "verify": ["typecheck","test"]（脚本必须真实存在于 scripts）',
    },
  };
}

/** checks 过滤：省略 = 全部；含未声明脚本名 → CHECK_NOT_DECLARED。 */
export function selectVerifyEntries(
  entries: VerifyEntry[],
  rawChecks: unknown,
): { entries: VerifyEntry[] } | { outcome: ToolOutcome } {
  if (!Array.isArray(rawChecks) || rawChecks.length === 0) return { entries };
  const wanted = rawChecks.map(String);
  const known = new Set(entries.map((e) => e.name));
  const unknown = wanted.filter((n) => !known.has(n));
  if (unknown.length > 0) {
    return {
      outcome: {
        ok: false,
        summary: `未声明的验证脚本：${unknown.join('、')}`,
        error: {
          code: 'CHECK_NOT_DECLARED',
          kind: 'invalid_args',
          message: `可用：${[...known].join('、')}`,
        },
      },
    };
  }
  return { entries: entries.filter((e) => wanted.includes(e.name)) };
}

/** 成功/失败/全跳过三种回执；data 字段与拆分前逐字一致。 */
export function buildVerifyOutcome(input: {
  pkg: VerifyPackage;
  dir: string;
  planEntries: VerifyEntry[];
  results: VerifyCheckResult[];
  sum: VerifySummary;
}): ToolOutcome {
  const { pkg, dir, planEntries, results, sum } = input;
  const data = {
    package: pkg,
    // 证据链：回执必须能回答「跑的是哪份 package.json、它声明了什么」。
    // 少了这两个字段，「解析错包」只能靠人比对源码才发现（见文件头 resolvePackageDir 注释）。
    packageName: packageNameOf(dir),
    directory: dir,
    verify: planEntries.map((e) => e.name),
    passed: sum.passed, failed: sum.failed, skipped: sum.skipped, total: sum.total, skippedChecks: sum.skippedChecks,
    checks: results,
  };
  if (sum.ok) {
    const skippedNote = sum.skipped ? `（跳过 ${sum.skipped}：${sum.skippedChecks.join('、')}）` : '';
    const durations = results.map((r) => `${r.name} ${r.durationMs}ms`).join('，');
    return {
      ok: true,
      summary: `验证通过 ${sum.passed}/${sum.total}${skippedNote}（${durations}）`,
      data,
    };
  }
  return verifyFailureOutcome(sum, results, data);
}

/** 失败 / 全跳过回执（VERIFY_FAILED / VERIFY_SKIPPED）。 */
function verifyFailureOutcome(
  sum: VerifySummary,
  results: VerifyCheckResult[],
  data: Record<string, unknown>,
): ToolOutcome {
  const failedNames = sum.failedChecks.join('、');
  const skippedNames = sum.skippedChecks.join('、');
  const skippedOnly = sum.failed === 0 && sum.skipped > 0;
  const skippedNote = sum.skipped ? `（跳过 ${sum.skipped}：${skippedNames}）` : '';
  return {
    ok: false,
    summary: skippedOnly
      ? `验证跳过 ${sum.skipped}/${sum.total}：${skippedNames}`
      : `验证失败 ${sum.failed}/${sum.total}：${failedNames}${skippedNote}`,
    error: {
      code: skippedOnly ? 'VERIFY_SKIPPED' : 'VERIFY_FAILED',
      kind: 'internal',
      message: skippedOnly ? `全部 ${sum.skipped} 个验证脚本因环境不可用被跳过` : formatVerifyFailure(sum.failedChecks, results),
      retryable: false,
    },
    data,
  };
}
