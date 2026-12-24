/**
 * 制品（artifacts）面板判据 · service 与安全不变量（轮 14 · 双循环互审）。
 *
 * 覆盖（此前 tests/ 0 条直接判据）：
 *  1. list 只列 artifact_path 非空的行、按 created_at 升序、字段映射；
 *  2. get 跨会话不可读；正文/字节数正确；空文件可读；缺失/目录/行不存在 → NotFound；
 *  3. 路径越界：词法 `../`、绝对路径、沙箱内符号链接指向外部 → ArtifactPathEscapeError；
 *  4. 超过 MAX_ARTIFACT_READ_BYTES → ArtifactTooLargeError（fstat 先判）；
 *  5. 沙箱根以分隔符结尾（`C:\` / `/`）时不得把所有路径误判越界（R14-C1）；
 *  6. 缺失文件的 ArtifactNotFoundError 保留底层 cause（R14-C5）。
 * HTTP 面（控制器/路由/错码注册）见 tests/artifacts-panel-http.test.ts。
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { SessionRepository, type SessionRow } from '../src/services/memory/session.repository.js';
import { ToolCallRepository } from '../src/services/memory/tool-call.repository.js';
import { ToolResultRepository } from '../src/services/memory/tool-result.repository.js';
import {
  ArtifactNotFoundError,
  ArtifactPathEscapeError,
  ArtifactService,
  ArtifactTooLargeError,
  MAX_ARTIFACT_READ_BYTES,
} from '../src/services/artifacts/artifact.service.js';
import { sha256Hex } from '../src/utils/hash.js';

const DEVICE = 'device-token-round14';
let db: Db;
let sessions: SessionRepository;
let toolCalls: ToolCallRepository;
let toolResults: ToolResultRepository;
let sandboxRoot: string;
let artifacts: ArtifactService;

function seedSession(token: string | null = DEVICE): SessionRow {
  return sessions.create({ provider: 'p', model: 'm', deviceTokenHash: token === null ? null : sha256Hex(token) });
}

async function seedArtifact(opts: {
  sessionId: string;
  name?: string;
  content?: string;
  artifactPath?: string;
  truncated?: boolean;
  sha256?: string | null;
  callId?: string;
}): Promise<{ resultId: string; relPath: string }> {
  const relPath = opts.artifactPath ?? `.artifacts/${opts.name ?? 'a.json'}`;
  const content = opts.content ?? '{"ok":true}';
  if (opts.artifactPath === undefined) {
    const abs = path.join(sandboxRoot, relPath);
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    await fsp.writeFile(abs, content, 'utf8');
  }
  const call = toolCalls.insert({
    sessionId: opts.sessionId, messageId: null,
    callId: opts.callId ?? `call-${Math.random().toString(36).slice(2)}`,
    toolName: 'fs.read', toolWireName: 'fs_read', displayName: '读取文件',
    category: 'file', source: 'builtin', risk: 'low', approvalMode: 'none', channel: 'react',
    iteration: 0, argsJson: '{}', argsDigest: 'digest',
  });
  const row = toolResults.insert({
    toolCallId: call.id, inlinePreview: content.slice(0, 20), artifactPath: relPath,
    bytes: Buffer.byteLength(content), truncated: opts.truncated ?? false, sha256: opts.sha256 ?? null,
  });
  return { resultId: row.id, relPath };
}

async function sparseFile(relPath: string, size: number): Promise<void> {
  const abs = path.join(sandboxRoot, relPath);
  await fsp.mkdir(path.dirname(abs), { recursive: true });
  const h = await fsp.open(abs, 'w');
  try { await h.truncate(size); } finally { await h.close(); }
}

beforeAll(async () => { sandboxRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'codelens-artifacts-')); });
afterAll(async () => { await fsp.rm(sandboxRoot, { recursive: true, force: true }); });
beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  sessions = new SessionRepository(db);
  toolCalls = new ToolCallRepository(db);
  toolResults = new ToolResultRepository(db);
  artifacts = new ArtifactService(toolResults, sandboxRoot);
});
afterEach(() => { db.close(); });

describe('R14-C3 service：列表/读取/归属', () => {
  it('list 只列 artifact_path 非空的行，按 created_at 升序并映射字段', async () => {
    const s = seedSession();
    const first = await seedArtifact({ sessionId: s.id, name: 'first.json', content: 'aaaa', truncated: true, sha256: 'deadbeef', callId: 'call-first' });
    const inlineCall = toolCalls.insert({
      sessionId: s.id, messageId: null, callId: 'call-inline', toolName: 'fs.read', toolWireName: 'fs_read',
      displayName: '读取文件', category: 'file', source: 'builtin', risk: 'low', approvalMode: 'none',
      channel: 'react', iteration: 0, argsJson: '{}', argsDigest: 'digest',
    });
    toolResults.insert({ toolCallId: inlineCall.id, inlinePreview: 'inline', artifactPath: null, bytes: 6, truncated: false, sha256: null });
    const second = await seedArtifact({ sessionId: s.id, name: 'second.json', content: 'bbbbbb' });

    const list = artifacts.list(s.id);
    expect(list.map((a) => a.path)).toEqual([first.relPath, second.relPath]);
    expect(list[0]).toMatchObject({ id: first.resultId, callId: 'call-first', toolName: 'fs.read', path: first.relPath, bytes: 4, truncated: true, sha256: 'deadbeef' });
    expect(list[1]!.truncated).toBe(false);
  });

  it('get 读出正文与字节数；跨会话不可读', async () => {
    const s1 = seedSession();
    const s2 = seedSession();
    const seeded = await seedArtifact({ sessionId: s1.id, content: '{"k":"v"}' });
    const detail = await artifacts.get(s1.id, seeded.resultId);
    expect(detail.content).toBe('{"k":"v"}');
    expect(detail.contentBytes).toBe(9);
    expect(detail.path).toBe(seeded.relPath);
    await expect(artifacts.get(s2.id, seeded.resultId)).rejects.toBeInstanceOf(ArtifactNotFoundError);
  });

  it('空文件可读：content="" 且 contentBytes=0', async () => {
    const s = seedSession();
    const seeded = await seedArtifact({ sessionId: s.id, name: 'empty.json', content: '' });
    const detail = await artifacts.get(s.id, seeded.resultId);
    expect(detail.content).toBe('');
    expect(detail.contentBytes).toBe(0);
  });

  it('文件缺失 / 目标是目录 / 行不存在 → ArtifactNotFoundError', async () => {
    const s = seedSession();
    const missing = await seedArtifact({ sessionId: s.id, artifactPath: '.artifacts/not-there.json' });
    await expect(artifacts.get(s.id, missing.resultId)).rejects.toBeInstanceOf(ArtifactNotFoundError);
    const dir = await seedArtifact({ sessionId: s.id, artifactPath: '.' });
    await expect(artifacts.get(s.id, dir.resultId)).rejects.toBeInstanceOf(ArtifactNotFoundError);
    await expect(artifacts.get(s.id, 'no-such-result-id')).rejects.toBeInstanceOf(ArtifactNotFoundError);
  });

  it('R14-C5 文件缺失时保留底层 cause（ENOENT 可追溯）', async () => {
    const s = seedSession();
    const missing = await seedArtifact({ sessionId: s.id, artifactPath: '.artifacts/absent-cause.json' });
    const err = await artifacts.get(s.id, missing.resultId).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ArtifactNotFoundError);
    const cause = (err as { cause?: unknown }).cause;
    expect(cause).toBeInstanceOf(Error);
    expect((cause as NodeJS.ErrnoException).code).toBe('ENOENT');
  });
});

describe('R14-C3 安全不变量：路径越界与大小上限', () => {
  it('词法 `../` 越界 → ArtifactPathEscapeError（即使文件真实存在）', async () => {
    const s = seedSession();
    const outsideName = `outside-${Date.now()}.txt`;
    const outsideAbs = path.join(sandboxRoot, '..', outsideName);
    await fsp.writeFile(outsideAbs, 'secret', 'utf8');
    try {
      const seeded = await seedArtifact({ sessionId: s.id, artifactPath: `../${outsideName}` });
      await expect(artifacts.get(s.id, seeded.resultId)).rejects.toBeInstanceOf(ArtifactPathEscapeError);
    } finally { await fsp.rm(outsideAbs, { force: true }); }
  });

  it('绝对路径越界 → ArtifactPathEscapeError', async () => {
    const s = seedSession();
    const outsideAbs = path.join(os.tmpdir(), `codelens-outside-${Date.now()}.txt`);
    await fsp.writeFile(outsideAbs, 'secret', 'utf8');
    try {
      const seeded = await seedArtifact({ sessionId: s.id, artifactPath: outsideAbs });
      await expect(artifacts.get(s.id, seeded.resultId)).rejects.toBeInstanceOf(ArtifactPathEscapeError);
    } finally { await fsp.rm(outsideAbs, { force: true }); }
  });

  it('沙箱内符号链接指向沙箱外 → ArtifactPathEscapeError', async () => {
    const s = seedSession();
    const linkName = `.artifacts/link-${Date.now()}.json`;
    const linkAbs = path.join(sandboxRoot, linkName);
    const outsideAbs = path.join(os.tmpdir(), `codelens-link-target-${Date.now()}.json`);
    await fsp.mkdir(path.dirname(linkAbs), { recursive: true });
    await fsp.writeFile(outsideAbs, '{"leak":true}', 'utf8');
    let created = false;
    try { await fsp.symlink(outsideAbs, linkAbs); created = true; } catch { created = false; }
    try {
      if (!created) return; // 宿主不允许建符号链接 → 跳过
      const seeded = await seedArtifact({ sessionId: s.id, artifactPath: linkName });
      await expect(artifacts.get(s.id, seeded.resultId)).rejects.toBeInstanceOf(ArtifactPathEscapeError);
    } finally {
      await fsp.rm(linkAbs, { force: true });
      await fsp.rm(outsideAbs, { force: true });
    }
  });

  it(`超过 ${MAX_ARTIFACT_READ_BYTES} 字节 → ArtifactTooLargeError（fstat 先判）`, async () => {
    const s = seedSession();
    const relPath = '.artifacts/too-big.json';
    await sparseFile(relPath, MAX_ARTIFACT_READ_BYTES + 1);
    const seeded = await seedArtifact({ sessionId: s.id, artifactPath: relPath });
    await expect(artifacts.get(s.id, seeded.resultId)).rejects.toBeInstanceOf(ArtifactTooLargeError);
  });

  it('R15-C9 等于 MAX_ARTIFACT_READ_BYTES 的文件可读（上限只拒「超过」，不拒「等于」）', async () => {
    const s = seedSession();
    const relPath = '.artifacts/exactly-max.json';
    await sparseFile(relPath, MAX_ARTIFACT_READ_BYTES);
    const seeded = await seedArtifact({ sessionId: s.id, artifactPath: relPath });
    const detail = await artifacts.get(s.id, seeded.resultId);
    expect(detail.contentBytes).toBe(MAX_ARTIFACT_READ_BYTES);
  });

  it('R14-C1 沙箱根以分隔符结尾（C:\\ 或 /）时不得把所有路径误判越界', async () => {
    const s = seedSession();
    const fsRoot = path.parse(sandboxRoot).root;
    const fileAbs = path.join(sandboxRoot, '.artifacts', 'root-edge.json');
    await fsp.mkdir(path.dirname(fileAbs), { recursive: true });
    await fsp.writeFile(fileAbs, '{"edge":1}', 'utf8');
    const relFromFsRoot = path.relative(fsRoot, fileAbs);
    const seeded = await seedArtifact({ sessionId: s.id, artifactPath: relFromFsRoot });
    const serviceAtRoot = new ArtifactService(toolResults, fsRoot);
    const detail = await serviceAtRoot.get(s.id, seeded.resultId);
    expect(detail.content).toBe('{"edge":1}');
  });

  it('R15-C8 非普通文件在 open 前被 stat 拒绝（FIFO/设备文件不阻塞；消息=不是普通文件）', async () => {
    const s = seedSession();
    const dir = await seedArtifact({ sessionId: s.id, artifactPath: '.' });
    const err = await artifacts.get(s.id, dir.resultId).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ArtifactNotFoundError);
    // 修复前：先 open('.','r')（Windows 直接 EISDIR → 「文件不存在」；POSIX 会走到 fstat 才判）。
    // 修复后：open 之前 stat 先拒非普通文件 → 消息恒为「不是普通文件」。
    expect((err as Error).message).toContain('不是普通文件');
  });

  it('R15-C8（POSIX）FIFO 在 open 前被 stat 拒绝，不阻塞（Windows 跳过：无 mkfifo）', async () => {
    if (process.platform === 'win32') return;
    const s = seedSession();
    const relPath = '.artifacts/pipe.fifo';
    const abs = path.join(sandboxRoot, relPath);
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    const { execFileSync } = await import('node:child_process');
    try {
      execFileSync('mkfifo', [abs]);
    } catch {
      return; // 宿主无 mkfifo → 跳过
    }
    const seeded = await seedArtifact({ sessionId: s.id, artifactPath: relPath });
    // 修复前：open(fifo,'r') 阻塞（端点无超时，用例会超时红）；修复后：stat 先拒，立即返回。
    const err = await artifacts.get(s.id, seeded.resultId).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ArtifactNotFoundError);
    expect((err as Error).message).toContain('不是普通文件');
  });

  it('R16-C4 二进制/非法 UTF-8：content 按 UTF-8 有损解码（U+FFFD），contentBytes 仍是字节数', async () => {
    const s = seedSession();
    const relPath = '.artifacts/binary-round16.bin';
    const abs = path.join(sandboxRoot, relPath);
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    await fsp.writeFile(abs, Buffer.from([0x00, 0xff, 0xfe, 0x41]));
    const seeded = await seedArtifact({ sessionId: s.id, artifactPath: relPath });
    const detail = await artifacts.get(s.id, seeded.resultId);
    expect(detail.contentBytes).toBe(4);
    expect(detail.content).toBe('\u0000\uFFFD\uFFFDA');
    expect(detail.content.length).toBe(4);
    // 有损解码后的 UTF-8 重编码体积（8）大于原始字节数（4）：接口不返回二进制原件。
    expect(Buffer.byteLength(detail.content, 'utf8')).toBeGreaterThan(detail.contentBytes);
  });
});
