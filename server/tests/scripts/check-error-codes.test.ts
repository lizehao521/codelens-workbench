/**
 * 错误码注册表闸（scripts/check-error-codes.mjs）的常设回归。
 *
 * 诊断（批次 1.1）：`server/src` 曾散落 11 个未登记的字面量码（靠显式 status 兜底），
 * 编译期 `Record<ErrorCodeValue, number>` 的完备性检查对它们无效。本测试锁住三件事：
 *   ① 当前仓库跑闸 exit 0（字面量码 / ErrorCode.X 引用全部已登记）；
 *   ② 合成夹具带未登记码 → exit 1 且输出含该假码（反证：脚本不是永远 PASS）；
 *   ③ 注释里的示例 / 动态码（变量、模板插值）不误报（脚本健壮性）。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isKnownErrorCode, statusForCode } from '../../src/utils/errors';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const script = path.join(repoRoot, 'scripts', 'check-error-codes.mjs');

const run = (args: string[]) =>
  spawnSync(process.execPath, [script, ...args], { cwd: repoRoot, encoding: 'utf8', timeout: 60_000 });

const REGISTRY_FIXTURE = [
  "export const ErrorCode = {",
  "  VALIDATION_ERROR: 'VALIDATION_ERROR',",
  "} as const;",
].join('\n');

/** 在临时目录搭一个最小 `server/src` 夹具并跑脚本，结束后清理。 */
function runFixture(files: Record<string, string[]>) {
  const root = mkdtempSync(path.join(tmpdir(), 'check-error-codes-'));
  try {
    mkdirSync(path.join(root, 'server', 'src', 'utils'), { recursive: true });
    writeFileSync(path.join(root, 'server', 'src', 'utils', 'errors.ts'), REGISTRY_FIXTURE, 'utf8');
    for (const [relPath, lines] of Object.entries(files)) {
      const abs = path.join(root, relPath);
      mkdirSync(path.dirname(abs), { recursive: true });
      writeFileSync(abs, lines.join('\n'), 'utf8');
    }
    return run([`--root=${root}`]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('check-error-codes · 错误码注册表闸', () => {
  it('① 当前仓库：所有字面量码 / ErrorCode 引用均已登记 → exit 0', () => {
    const r = run([]);
    expect(r.status, `stdout: ${r.stdout}\nstderr: ${r.stderr}`).toBe(0);
    expect(r.stdout).toContain('[PASS] E1 注册表可解析');
    expect(r.stdout).toContain('[PASS] E3 全部字面量码');
    expect(r.stdout).toContain('PASS：3/3 项通过');
  });

  it('② 合成夹具含未登记码 → exit 1，输出点名该假码（反证非永绿）', () => {
    const fake = 'FAKE_UNREGISTERED_BATCH11';
    const r = runFixture({
      'server/src/x.ts': [
        'export function f(): never {',
        `  throw new AppError('${fake}', 'x', 400);`,
        '}',
      ],
    });
    expect(r.status, `stdout: ${r.stdout}\nstderr: ${r.stderr}`).toBe(1);
    expect(r.stdout).toContain(fake);
    expect(r.stdout).toContain('[FAIL] E3');
  });

  it('③ 注释示例与动态码不误报（仅统计真实字面量 / ErrorCode 引用）', () => {
    const r = runFixture({
      'server/src/x.ts': [
        "// new AppError('COMMENTED_FAKE_CODE', 'x', 400);",
        '/* ErrorCode.COMMENTED_REF_FAKE */',
        'export function f(codeVar: string, suffix: string): void {',
        '  const ok = ErrorCode.VALIDATION_ERROR;',
        "  void new AppError('VALIDATION_ERROR', 'ok');",
        '  void new AppError(codeVar, "dynamic");',
        '  void new AppError(`TEMPLATE_FAKE_${suffix}`, "dynamic");',
        '  void ok;',
        '}',
      ],
    });
    expect(r.status, `stdout: ${r.stdout}\nstderr: ${r.stderr}`).toBe(0);
    expect(r.stdout).not.toContain('COMMENTED_FAKE_CODE');
    expect(r.stdout).not.toContain('COMMENTED_REF_FAKE');
    expect(r.stdout).not.toContain('TEMPLATE_FAKE_');
    expect(r.stdout).toContain('PASS：3/3 项通过');
  });

  // 互审 P1（rev-abort-fix → 错误码侧）：11 个补登记码的默认状态要有回归钉。
  // 调用点目前都显式传 status，默认值写错不会在运行时暴露，只能靠这张表兜住。
  it('④ 批次 1.1 补登记的 11 个码：knownCode 为真且默认状态与调用点显式 status 一致', () => {
    const expected: Record<string, number> = {
      FORBIDDEN: 403,
      JUDGE_DEEP_BAD_BASEURL: 400,
      PLAN_NOT_FOUND: 404,
      PLAN_INVALID_TRANSITION: 409,
      PLUGIN_NOT_FOUND: 404,
      PLUGIN_ID_EXISTS: 409,
      SECURITY_DENIED: 403,
      SESSION_ACCESS_DENIED: 403,
      SKILL_LIBRARY_DISABLED: 409,
      SKILL_SECRET_DETECTED: 400,
      CHECKPOINT_PRUNED: 409,
    };
    for (const [code, status] of Object.entries(expected)) {
      expect(isKnownErrorCode(code), `${code} 应已登记`).toBe(true);
      expect(statusForCode(code), `${code} 默认状态`).toBe(status);
    }
  });
});
