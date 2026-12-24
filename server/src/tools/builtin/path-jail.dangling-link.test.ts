/**
 * 判据：写路径上的「悬空软链」不得被当成新叶子放行（R6-Q2）。
 *
 * 背景（为什么必须有这份用例）：
 *   `path-jail` 的写分支用 `existsSync(target)` 判「是不是新叶子」，而 existsSync 会**跟随**
 *   符号链接 —— 悬空链接（target 不存在）返回 false，于是走进 `nearestExistingAncestor`：
 *   取父目录 realpath + 叶子名，得到「沙箱内的那个链接本身」，判决 ok。随后 `fs.write`
 *   的 `writeFile` 跟随链接，落到沙箱外的目标路径。`hardlinkRejectionSync` 拦不住它：
 *   符号链接的 lstat.nlink = 1，isDirectory() = false，两条都不命中。
 *
 * 运行方式：`cd server && npx vitest run src/tools/builtin/path-jail.dangling-link.test.ts`
 * 预期结果：全绿。前两条在修前必须红（sync/async 各一条），后两条是对照组，
 *  防止「一律拒绝软链」式过度收紧把合法的沙箱内软链写入也杀掉。
 */
import { existsSync, mkdirSync, mkdtempSync, symlinkSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveInSandbox, resolveInSandboxAsync } from './path-jail.js';

const bases: string[] = [];

function makeFixture(): { sandbox: string; outside: string } {
  const base = mkdtempSync(path.join(os.tmpdir(), 'path-jail-dangling-'));
  bases.push(base);
  const sandbox = path.join(base, 'sandbox');
  const outside = path.join(base, 'outside');
  mkdirSync(sandbox, { recursive: true });
  mkdirSync(outside, { recursive: true });
  return { sandbox, outside };
}

/** 平台不允许建软链（Windows 未开开发者模式 / 无权限）时静默跳过，避免把环境限制误判成回归。 */
function trySymlink(target: string, link: string): boolean {
  try {
    symlinkSync(target, link);
    return true;
  } catch {
    return false;
  }
}

afterEach(async () => {
  const pending = bases.splice(0);
  await Promise.all(pending.map((base) => rm(base, { recursive: true, force: true })));
});

describe('path-jail：悬空软链不得成为写入落点（R6-Q2）', () => {
  it('sync：叶子是指向沙箱外的悬空软链 → 拒绝', () => {
    const { sandbox, outside } = makeFixture();
    const link = path.join(sandbox, 'escape.txt');
    if (!trySymlink(path.join(outside, 'pwned.txt'), link)) return;
    // 前置：链接是悬空的（exists 跟随链接 → false），这正是「新叶子」判定的误判来源。
    expect(existsSync(link)).toBe(false);

    const verdict = resolveInSandbox(sandbox, 'escape.txt', true);

    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.code).toBe('PATH_TRAVERSAL');
  });

  it('async：同一悬空软链 → 拒绝', async () => {
    const { sandbox, outside } = makeFixture();
    const link = path.join(sandbox, 'escape.txt');
    if (!trySymlink(path.join(outside, 'pwned.txt'), link)) return;
    expect(existsSync(link)).toBe(false);

    const verdict = await resolveInSandboxAsync(sandbox, 'escape.txt', true);

    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.code).toBe('PATH_TRAVERSAL');
  });

  it('async：悬空的中间目录（mkdir 会跟着落到沙箱外）也拒绝', async () => {
    const { sandbox, outside } = makeFixture();
    const link = path.join(sandbox, 'escape-dir');
    if (!trySymlink(path.join(outside, 'missing-dir'), link)) return;

    const verdict = await resolveInSandboxAsync(sandbox, 'escape-dir/new.txt', true);

    expect(verdict.ok).toBe(false);
  });

  it('对照：真新叶子仍可写（不得因本闸误杀）', async () => {
    const { sandbox } = makeFixture();

    const verdict = await resolveInSandboxAsync(sandbox, 'fresh/new.txt', true);

    expect(verdict.ok).toBe(true);
  });

  it('对照：沙箱内的活软链 + 新叶子仍可写（不得因本闸误杀）', async () => {
    const { sandbox } = makeFixture();
    const realDir = path.join(sandbox, 'real');
    mkdirSync(realDir);
    if (!trySymlink(realDir, path.join(sandbox, 'alias'))) return;

    const verdict = await resolveInSandboxAsync(sandbox, 'alias/new.txt', true);

    expect(verdict.ok).toBe(true);
  });
});
