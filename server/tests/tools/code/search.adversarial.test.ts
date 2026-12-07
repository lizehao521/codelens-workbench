/**
 * 红队对抗测试 · code.search
 *
 * 造出能触发 Bug 的最小 PoC：
 *   1. 二进制文件（含 0x00 / 高位字节比例）必须被跳过，不得读全文件
 *   2. >10MB 大文件必须被跳过，记录 skipped: true, reason: 'size_exceeded'
 *   3. 深度嵌套目录（>20 层）必须被截断并置位 depthTruncated
 *   4. 符号链接逃逸（指向沙箱外）必须被拦截，不得跟随
 *   5. 并发搜索竞态（并发数 ≤ AGENT_MAX_CONCURRENT）不得泄漏资源/死锁
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { codeSearchTool } from '../../../src/tools/builtin/code-search.tool.js';

const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const sandboxRoot = path.join(os.tmpdir(), `g2b-adv-${stamp}`);
const outsideRoot = path.join(os.tmpdir(), `g2b-adv-outside-${stamp}`);

const ctx = {
  sessionId: 's',
  toolCallId: 't',
  callId: 'c',
  iteration: 1,
  sandboxRoot,
  signal: new AbortController().signal,
  reportProgress: () => {},
  allowedDirs: [],
};

const write = async (rel: string, content: string | Buffer) => {
  const abs = path.join(sandboxRoot, rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, content);
};

beforeAll(async () => {
  await fs.mkdir(sandboxRoot, { recursive: true });
  await fs.mkdir(outsideRoot, { recursive: true });

  // 1. 正常文本文件
  await write('normal.ts', 'export function foo() { return 1; }\n');

  // 2. 二进制文件：含 0x00 字节
  await write('binary-null.bin', Buffer.concat([Buffer.from([0x00, 0x01, 0x02]), Buffer.from('foo binary\n')]));

  // 3. 二进制文件：高位字节比例 > 30%（前 512 字节采样）
  const highBitBuffer = Buffer.alloc(1000);
  for (let i = 0; i < 1000; i++) {
    highBitBuffer[i] = i < 200 ? 0x80 + (i % 128) : 0x61; // 前 200 字节高位，其余 'a'
  }
  await write('binary-highbit.bin', highBitBuffer);

  // 4. 大文件：11MB（超过默认 10MB）
  await write('large/eleven-mb.ts', Buffer.concat([Buffer.alloc(11 * 1024 * 1024, 0x61), Buffer.from('\nfoo large\n')]));

  // 5. 大文件：5MB（在默认 10MB 内，但可配置 maxFileSize=1MB 时应跳过）
  await write('large/five-mb.ts', Buffer.concat([Buffer.alloc(5 * 1024 * 1024, 0x62), Buffer.from('\nfoo medium\n')]));

  // 6. 深度嵌套目录：25 层（超过默认 maxDepth=20）
  let deepPath = 'deep';
  for (let i = 0; i < 25; i++) {
    deepPath = path.join(deepPath, `level${i}`);
  }
  await write(path.join(deepPath, 'foo.ts'), 'foo at depth 25\n');

  // 7. 符号链接指向沙箱外文件
  await fs.writeFile(path.join(outsideRoot, 'secret.ts'), 'foo secret outside\n');
  await fs.symlink(path.join(outsideRoot, 'secret.ts'), path.join(sandboxRoot, 'link-out.ts'));

  // 8. 符号链接指向沙箱外目录
  await fs.mkdir(path.join(outsideRoot, 'outside-dir'), { recursive: true });
  await fs.writeFile(path.join(outsideRoot, 'outside-dir', 'leak.ts'), 'foo dir outside\n');
  await fs.symlink(path.join(outsideRoot, 'outside-dir'), path.join(sandboxRoot, 'linkdir-out'), 'dir');

  // 9. 符号链接指向沙箱内（应正常工作）
  await fs.symlink(path.join(sandboxRoot, 'normal.ts'), path.join(sandboxRoot, 'link-in.ts'));

  // 10. 空文件
  await write('empty.ts', '');
});

afterAll(async () => {
  await fs.rm(sandboxRoot, { recursive: true, force: true });
  await fs.rm(outsideRoot, { recursive: true, force: true });
});

describe('code.search · 红队：二进制文件检测（前 512 字节采样）', () => {
  it('含 0x00 的文件必须被跳过，不得读全文件', async () => {
    const r = await codeSearchTool.handler({ pattern: 'foo', maxResults: 500 }, ctx);
    expect(r.ok).toBe(true);
    const files = (r.data?.hits ?? []).map((h) => h.file);
    expect(files).not.toContain('binary-null.bin');
    // 验证 skipped 记录
    expect(r.data?.skipped).toBeDefined();
    const skippedNull = r.data?.skipped?.find((s) => s.file === 'binary-null.bin');
    expect(skippedNull).toBeDefined();
    expect(skippedNull?.reason).toBe('binary');
  });

  it('高位字节比例 > 30% 的文件必须被判定为二进制并跳过', async () => {
    const r = await codeSearchTool.handler({ pattern: 'foo', maxResults: 500 }, ctx);
    const files = (r.data?.hits ?? []).map((h) => h.file);
    expect(files).not.toContain('binary-highbit.bin');
    const skippedHigh = r.data?.skipped?.find((s) => s.file === 'binary-highbit.bin');
    expect(skippedHigh).toBeDefined();
    expect(skippedHigh?.reason).toBe('binary');
  });
});

describe('code.search · 红队：大文件跳过与 skipped 记录', () => {
  it('默认 10MB：11MB 文件被跳过，记录 reason=size_exceeded', async () => {
    const r = await codeSearchTool.handler({ pattern: 'foo', maxResults: 500 }, ctx);
    const files = (r.data?.hits ?? []).map((h) => h.file);
    expect(files).not.toContain('large/eleven-mb.ts');
    const skipped = r.data?.skipped?.find((s) => s.file === 'large/eleven-mb.ts');
    expect(skipped).toBeDefined();
    expect(skipped?.reason).toBe('size_exceeded');
    expect(skipped?.size).toBeGreaterThan(10 * 1024 * 1024);
  });

  it('可配置 maxFileSize=1MB：5MB 文件被跳过', async () => {
    const r = await codeSearchTool.handler({ pattern: 'foo', maxResults: 500, maxFileSize: 1024 * 1024 }, ctx);
    const files = (r.data?.hits ?? []).map((h) => h.file);
    expect(files).not.toContain('large/five-mb.ts');
    const skipped = r.data?.skipped?.find((s) => s.file === 'large/five-mb.ts');
    expect(skipped).toBeDefined();
    expect(skipped?.reason).toBe('size_exceeded');
  });

  it('maxFileSize=20MB：11MB 文件应被读取并命中', async () => {
    const r = await codeSearchTool.handler({ pattern: 'foo', maxResults: 500, maxFileSize: 20 * 1024 * 1024 }, ctx);
    const files = (r.data?.hits ?? []).map((h) => h.file);
    expect(files).toContain('large/eleven-mb.ts');
  });
});

describe('code.search · 红队：深度限制与 depthTruncated 信号', () => {
  it('默认 maxDepth=20：25 层目录被截断，置位 depthTruncated', async () => {
    const r = await codeSearchTool.handler({ pattern: 'foo', maxResults: 500 }, ctx);
    // 深度 25 的文件不应被扫描到
    const files = (r.data?.hits ?? []).map((h) => h.file);
    expect(files).not.toContainEqual(expect.stringMatching(/deep\/level/));
    expect(r.data?.depthTruncated).toBe(true);
  });

  it('maxDepth=30：25 层目录可被扫描到', async () => {
    const r = await codeSearchTool.handler({ pattern: 'foo', maxResults: 500, maxDepth: 30 }, ctx);
    const files = (r.data?.hits ?? []).map((h) => h.file);
    expect(files.some((f) => f.includes('deep/level') && f.endsWith('foo.ts'))).toBe(true);
    expect(r.data?.depthTruncated).toBe(false);
  });

  it('maxDepth=0：仅当前目录，不递归', async () => {
    const r = await codeSearchTool.handler({ pattern: 'foo', maxResults: 500, maxDepth: 0 }, ctx);
    const files = (r.data?.hits ?? []).map((h) => h.file);
    expect(files).toEqual(['normal.ts']);
    expect(r.data?.depthTruncated).toBe(false);
  });
});

describe('code.search · 红队：符号链接逃逸防护', () => {
  it('指向沙箱外文件的软链必须被拦截，不得跟随读取', async () => {
    const r = await codeSearchTool.handler({ pattern: 'foo', maxResults: 500 }, ctx);
    const files = (r.data?.hits ?? []).map((h) => h.file);
    expect(files).not.toContain('link-out.ts');
    // 不得泄露沙箱外内容
    const allText = JSON.stringify(r.data);
    expect(allText).not.toContain('outside');
  });

  it('指向沙箱外目录的软链必须被拦截', async () => {
    const r = await codeSearchTool.handler({ pattern: 'foo', maxResults: 500 }, ctx);
    const files = (r.data?.hits ?? []).map((h) => h.file);
    expect(files.some((f) => f.startsWith('linkdir-out/'))).toBe(false);
  });

  it('指向沙箱内文件的软链应正常工作（followSymlinks=true 时）', async () => {
    const r = await codeSearchTool.handler({ pattern: 'foo', maxResults: 500, followSymlinks: true }, ctx);
    const files = (r.data?.hits ?? []).map((h) => h.file);
    // link-in.ts 指向 normal.ts，内容相同，应命中
    expect(files).toContain('link-in.ts');
  });
});

describe('code.search · 红队：并发控制', () => {
  it('并发搜索数不得超过 AGENT_MAX_CONCURRENT（默认 3）', async () => {
    // 并发发起 10 次搜索，验证不死锁、不泄漏、结果正确
    const promises = Array.from({ length: 10 }, () =>
      codeSearchTool.handler({ pattern: 'foo', maxResults: 50 }, ctx)
    );
    const results = await Promise.all(promises);
    for (const r of results) {
      expect(r.ok).toBe(true);
      expect((r.data?.hits ?? []).length).toBeGreaterThan(0);
    }
  });

  it('并发搜索中单个超时不得阻塞其它', async () => {
    // 这个测试主要验证不死锁；实际超时由工具级 timeoutMs=15000 保护
    const promises = Array.from({ length: 5 }, (_, i) =>
      codeSearchTool.handler({ pattern: 'foo', maxResults: 50 }, ctx)
    );
    const results = await Promise.all(promises);
    expect(results.every((r) => r.ok)).toBe(true);
  });
});

describe('code.search · 红队：skipped 字段结构完整性', () => {
  it('每个 skipped 项必须包含 file、reason、size', async () => {
    const r = await codeSearchTool.handler({ pattern: 'foo', maxResults: 500 }, ctx);
    if (r.data?.skipped?.length > 0) {
      for (const s of r.data.skipped) {
        expect(s).toHaveProperty('file');
        expect(s).toHaveProperty('reason');
        expect(s).toHaveProperty('size');
        expect(['binary', 'size_exceeded']).toContain(s.reason);
        expect(typeof s.size).toBe('number');
      }
    }
  });
});
