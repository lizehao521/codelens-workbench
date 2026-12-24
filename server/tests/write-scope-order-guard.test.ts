/**
 * 写范围锁「jail 先于 scope」静态护栏（DEBATE-C1 · 轮 42）
 *
 * 诊断（轮 41 剩余风险辩论 R41-A1）：
 *   `writeScopeFor` 是**纯词法闸**（`normalizeRelPath` = `path.posix.normalize` + 去尾斜杠，
 *   无 IO、不解析软链）；物理边界由 `path-jail.resolveInSandboxAsync` 的 realpath 负责。
 *   现状顺序正确（jail 在 scope 之前），但「顺序契约」0 判据 —— 把 scope 校验挪到 jail 之前、
 *   或把实参从 `jail.sandboxRelative` 改成原始 `String(args.path)`，全量测试不会红。
 *
 * 本判据只读 `fs-write.tool.ts` 源码做静态断言（不改 protected 的两个 write-scope 测试）：
 *   ① `resolveInSandboxAsync(` 在源文件中的位置 < `writeScopeFor(` 的位置；
 *   ② `writeScopeFor(` 的实参是 `jail.sandboxRelative`（非 `String(args.path)` 原串）；
 *   ③ rename 分支 `newJail` → `writeScopeFor(newJail.sandboxRelative` 同型。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = readFileSync(path.join(here, '..', 'src', 'tools', 'builtin', 'fs-write.tool.ts'), 'utf8');

describe('DEBATE-C1 · 写范围锁「jail 先于 scope」静态护栏', () => {
  it('① resolveInSandboxAsync( 在源文件中的位置 < writeScopeFor( 的位置', () => {
    const jailAt = src.indexOf('resolveInSandboxAsync(');
    const scopeAt = src.indexOf('writeScopeFor(');
    expect(jailAt, 'resolveInSandboxAsync( 必须存在').toBeGreaterThan(-1);
    expect(scopeAt, 'writeScopeFor( 必须存在').toBeGreaterThan(-1);
    expect(jailAt, 'path-jail 必须先于写范围锁（词法闸不能抢物理边界）').toBeLessThan(scopeAt);
  });

  it('② writeScopeFor 的实参是 jail.sandboxRelative（不是 String(args.path) 原串）', () => {
    expect(src).toContain('writeScopeFor(jail.sandboxRelative');
    expect(src).not.toMatch(/writeScopeFor\(\s*String\(args\.path/);
  });

  it('③ rename 分支 newJail → writeScopeFor(newJail.sandboxRelative 同型', () => {
    expect(src).toContain('writeScopeFor(newJail.sandboxRelative');
  });
});
