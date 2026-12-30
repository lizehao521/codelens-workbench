/**
 * 批次 2.6 · 6 个 memory 仓储收口到 repositories/ 单一实现验证。
 *
 * 覆盖：
 *   1. 旧路径 shim 与新路径模块的运行时类引用 === 同一性；
 *   2. 6 个新位置仓储在真实内存库上的 CRUD smoke；
 *   3. 旧 shim 实例与新路径实例数据互通；
 *   4. 目录与基线守卫（新实现 ≤295 行、旧 shim ≤80 行且无类实现）。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createDb, type Db } from '../src/repositories/db.js';
import { bootstrapSchema } from '../src/repositories/db-bootstrap.js';
import * as oldApproval from '../src/services/memory/approval.repository.js';
import * as newApproval from '../src/repositories/approval.repository.js';
import * as oldMessage from '../src/services/memory/message.repository.js';
import * as newMessage from '../src/repositories/message.repository.js';
import * as oldProvider from '../src/services/memory/provider-capability.repository.js';
import * as newProvider from '../src/repositories/provider-capability.repository.js';
import * as oldSession from '../src/services/memory/session.repository.js';
import * as newSession from '../src/repositories/session.repository.js';
import * as oldToolCall from '../src/services/memory/tool-call.repository.js';
import * as newToolCall from '../src/repositories/tool-call.repository.js';
import * as oldToolResult from '../src/services/memory/tool-result.repository.js';
import * as newToolResult from '../src/repositories/tool-result.repository.js';

const REPO_FILES = [
  { name: 'approval', cls: 'ApprovalRepository' },
  { name: 'message', cls: 'MessageRepository' },
  { name: 'provider-capability', cls: 'ProviderCapabilityRepository' },
  { name: 'session', cls: 'SessionRepository' },
  { name: 'tool-call', cls: 'ToolCallRepository' },
  { name: 'tool-result', cls: 'ToolResultRepository' },
];

function lineCountOf(rel: string): number {
  const abs = fileURLToPath(new URL(rel, import.meta.url));
  return readFileSync(abs, 'utf8').split('\n').length;
}

describe('批次 2.6 仓储收口 · 模块同一性', () => {
  it('6 个仓储旧 shim 导出与新模块导出引用 === 同一', () => {
    expect(oldApproval.ApprovalRepository).toBe(newApproval.ApprovalRepository);
    expect(oldMessage.MessageRepository).toBe(newMessage.MessageRepository);
    expect(oldProvider.ProviderCapabilityRepository).toBe(newProvider.ProviderCapabilityRepository);
    expect(oldSession.SessionRepository).toBe(newSession.SessionRepository);
    expect(oldToolCall.ToolCallRepository).toBe(newToolCall.ToolCallRepository);
    expect(oldToolResult.ToolResultRepository).toBe(newToolResult.ToolResultRepository);
  });

  it('6 个新路径导出均为 class 构造函数（typeof function）', () => {
    const classes = [
      newApproval.ApprovalRepository,
      newMessage.MessageRepository,
      newProvider.ProviderCapabilityRepository,
      newSession.SessionRepository,
      newToolCall.ToolCallRepository,
      newToolResult.ToolResultRepository,
    ];
    for (const cls of classes) {
      expect(typeof cls).toBe('function');
    }
  });

  it('6 个新实现落位 repositories/ 且行数 ≤295；旧 shim ≤80 行且无 class 实现', () => {
    for (const item of REPO_FILES) {
      const newRel = `../src/repositories/${item.name}.repository.ts`;
      const oldRel = `../src/services/memory/${item.name}.repository.ts`;
      const newAbs = fileURLToPath(new URL(newRel, import.meta.url));
      const oldAbs = fileURLToPath(new URL(oldRel, import.meta.url));
      expect(existsSync(newAbs)).toBe(true);
      expect(existsSync(oldAbs)).toBe(true);
      expect(lineCountOf(newRel)).toBeLessThanOrEqual(295);
      expect(lineCountOf(oldRel)).toBeLessThanOrEqual(80);
      expect(readFileSync(oldAbs, 'utf8').includes(`class ${item.cls}`)).toBe(false);
    }
  });
});

describe('批次 2.6 仓储收口 · 内存库 CRUD 与 shim 同源', () => {
  let db: Db;

  beforeEach(() => {
    db = createDb(':memory:');
    bootstrapSchema(db);
  });

  afterEach(() => {
    db.close();
  });

  it('SessionRepository 与 MessageRepository CRUD smoke', () => {
    const sessions = new newSession.SessionRepository(db);
    const messages = new newMessage.MessageRepository(db);
    const s = sessions.create({ provider: 'deepseek', model: 'deepseek-chat', title: '收口验证' });
    expect(sessions.get(s.id)?.title).toBe('收口验证');
    const m1 = messages.insert({ sessionId: s.id, role: 'user', content: '你好批次2.6' });
    const m2 = messages.insert({ sessionId: s.id, role: 'assistant', content: '已收口' });
    expect(m1.seq).toBe(1);
    expect(m2.seq).toBe(2);
    expect(messages.get(m2.id)?.content).toBe('已收口');
    expect(messages.listBySession(s.id).map((r) => r.seq)).toEqual([1, 2]);
    messages.finalize(m2.id, { finishReason: 'stop', tokens: 12 });
    expect(messages.get(m2.id)?.finish_reason).toBe('stop');
  });

  it('ToolCallRepository 与 ToolResultRepository CRUD smoke', () => {
    const sid = new newSession.SessionRepository(db).create({ provider: 'deepseek', model: 'm' }).id;
    const tcs = new newToolCall.ToolCallRepository(db);
    const trs = new newToolResult.ToolResultRepository(db);
    const tc = tcs.insert({
      sessionId: sid,
      messageId: null,
      callId: 'call_b26_1',
      toolName: 'fs.read',
      toolWireName: 'fs_read',
      displayName: '读取文件',
      category: 'file',
      source: 'builtin',
      risk: 'low',
      approvalMode: 'none',
      channel: 'native',
      iteration: 1,
      argsJson: '{}',
      argsDigest: 'digest-1',
    });
    expect(tcs.get(tc.id)?.status).toBe('pending');
    tcs.markRunning(tc.id);
    tcs.markFinished(tc.id, { status: 'success', resultSummary: 'ok' });
    expect(tcs.get(tc.id)?.status).toBe('success');
    const tr = trs.insert({
      toolCallId: tc.id,
      inlinePreview: 'preview',
      artifactPath: null,
      bytes: 7,
      truncated: false,
      sha256: 'a'.repeat(64),
    });
    expect(trs.getByCallId(tc.id)?.id).toBe(tr.id);
    expect(trs.getByCallId(tc.id)?.bytes).toBe(7);
  });

  it('ApprovalRepository 与 ProviderCapabilityRepository CRUD smoke', () => {
    const sid = new newSession.SessionRepository(db).create({ provider: 'deepseek', model: 'm' }).id;
    const tc = new newToolCall.ToolCallRepository(db).insert({
      sessionId: sid,
      messageId: null,
      callId: 'call_b26_ap',
      toolName: 'fs.write',
      toolWireName: 'fs_write',
      displayName: '写文件',
      category: 'file',
      source: 'builtin',
      risk: 'high',
      approvalMode: 'hard',
      channel: 'native',
      iteration: 1,
      argsJson: '{}',
      argsDigest: 'digest-2',
    });
    const aps = new newApproval.ApprovalRepository(db);
    const ap = aps.insert({
      sessionId: sid,
      toolCallId: tc.id,
      toolName: 'fs.write',
      argsDigest: 'digest-2',
      challengeTokenHash: 'b'.repeat(64),
      expiresAt: Date.now() + 60_000,
    });
    expect(aps.getPendingByToolCall(tc.id)?.id).toBe(ap.id);
    expect(aps.decide(ap.id, 'allow_once', '验证通过').decision).toBe('allow_once');
    const provs = new newProvider.ProviderCapabilityRepository(db);
    provs.upsert({
      provider: 'deepseek',
      model: 'deepseek-chat',
      supportsFunctionCalling: true,
      probeStatus: 'supported',
      contextWindow: 64000,
    });
    expect(provs.get('deepseek', 'deepseek-chat')?.supports_function_calling).toBe(1);
    expect(provs.get('deepseek', 'deepseek-chat')?.probe_status).toBe('supported');
  });

  it('旧 shim 实例与新路径实例操作同一 db 数据互通', () => {
    const oldRepo = new oldSession.SessionRepository(db);
    const newRepo = new newSession.SessionRepository(db);
    const created = oldRepo.create({ provider: 'deepseek', model: 'deepseek-chat', title: 'shim写入' });
    expect(newRepo.get(created.id)?.title).toBe('shim写入');
    const viaNew = newRepo.create({ provider: 'deepseek', model: 'deepseek-chat', title: '新路径写入' });
    expect(oldRepo.get(viaNew.id)?.title).toBe('新路径写入');
  });
});
