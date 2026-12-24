/**
 * 判据 · 制品读盘前 TOCTOU 守卫（R16-C5 / 悬置项 P-09）。
 *
 * 背景：`realpath`（resolveWithinSandbox）→ `stat` → `open(abs,'r')` 之间有被换文件的窗口；
 * `.artifacts` 对 Agent 可写。守卫二件套：
 *  1. `openArtifactFile`：POSIX 加 `O_NOFOLLOW`（realpath 之后若 abs 被换成符号链接 → ELOOP）；
 *     Windows `fs.constants.O_NOFOLLOW` 为 null → 退化 `'r'`（换链靠平台语义另行约束）。
 *  2. `sameFileIdentity(pre, post)`：pre-stat 与 open 后 fstat 的 dev/ino 比对（换文件可发现）。
 *
 * 本文件只测这两个导出函数（无 DB 夹具）；`get()` 端到端行为见 tests/artifacts-panel.test.ts。
 * 注：POSIX 符号链接用例在 win32 直接返回（本机 win32 不执行）。
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/artifacts-read-guard.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { openArtifactFile, sameFileIdentity } from '../src/services/artifacts/artifact.service.js';

let root: string;

beforeAll(async () => {
  root = await fsp.mkdtemp(path.join(os.tmpdir(), 'codelens-artifacts-guard-'));
});
afterAll(async () => {
  await fsp.rm(root, { recursive: true, force: true });
});

describe('R16-C5 读盘前 TOCTOU 守卫（P-09：O_NOFOLLOW + dev/ino 身份比对）', () => {
  it('sameFileIdentity：同一文件（dev+ino）true；不同文件 false', async () => {
    const a = path.join(root, 'toc-a.txt');
    const b = path.join(root, 'toc-b.txt');
    await fsp.writeFile(a, 'A', 'utf8');
    await fsp.writeFile(b, 'B', 'utf8');
    const [sa1, sa2, sb] = await Promise.all([fsp.stat(a), fsp.stat(a), fsp.stat(b)]);
    expect(sameFileIdentity(sa1, sa2)).toBe(true);
    expect(sameFileIdentity(sa1, sb)).toBe(false);
  });

  it('openArtifactFile：POSIX 上拒绝符号链接（O_NOFOLLOW → ELOOP）；win32 跳过（O_NOFOLLOW 为 null）', async () => {
    if (process.platform === 'win32') return;
    const target = path.join(root, 'toc-target.txt');
    const link = path.join(root, 'toc-link.txt');
    await fsp.writeFile(target, 'T', 'utf8');
    let created = false;
    try {
      await fsp.symlink(target, link);
      created = true;
    } catch {
      created = false;
    }
    if (!created) return; // 宿主不允许建符号链接 → 跳过
    try {
      await expect(openArtifactFile(link)).rejects.toThrow();
    } finally {
      await fsp.rm(link, { force: true });
    }
  });

  it('openArtifactFile + sameFileIdentity 对普通文件仍正常（回归锁）', async () => {
    const file = path.join(root, 'toc-plain.txt');
    await fsp.writeFile(file, 'plain', 'utf8');
    const pre = await fsp.stat(file);
    const handle = await openArtifactFile(file);
    try {
      const post = await handle.stat();
      expect(post.isFile()).toBe(true);
      expect(sameFileIdentity(pre, post)).toBe(true);
    } finally {
      await handle.close();
    }
  });
});
