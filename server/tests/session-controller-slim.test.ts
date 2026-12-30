/**
 * 判据 · SessionsController 减脂（F-17 / §5 批次 3.2）：DTO mapper 与业务编排下沉。
 * 静态结构 + 真实内存 SQLite 行为等价双轨验证；hermetic，零外部服务依赖。
 */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import type { Request, Response } from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { SessionRepository } from '../src/repositories/session.repository.js';
import { MessageRepository, type MessageRow } from '../src/repositories/message.repository.js';
import { ToolCallRepository, type ToolCallRow } from '../src/repositories/tool-call.repository.js';
import { ApprovalRepository, type ApprovalRow } from '../src/repositories/approval.repository.js';
import { SessionsController } from '../src/controllers/sessions.controller.js';
import { publicSession, safeParseJson, safeParseSummary, toApprovalView, toMessageView, toToolCallView } from '../src/services/session/session.mapper.js';
import { buildSessionDetail, createSessionForDevice } from '../src/services/session/session.service.js';
import { sha256Hex } from '../src/utils/hash.js';

const TARGETS = [
  'src/controllers/sessions.controller.ts',
  'src/services/session/session.mapper.ts',
  'src/services/session/session.service.ts',
  'tests/session-controller-slim.test.ts',
];
const LEGACY_TOKEN = `dt_${'a'.repeat(24)}`;
const SESSION_KEYS = ['channelMode', 'createdAt', 'degraded', 'id', 'messageCount', 'model',
  'project', 'provider', 'summary', 'thinkingLevel', 'title', 'totalTokens', 'updatedAt'].sort();
const MESSAGE_KEYS = ['content', 'createdAt', 'id', 'isSummary', 'reasoningContent', 'role', 'segments', 'seq', 'tokens'].sort();
const TOOL_CALL_KEYS = ['approvalMode', 'arguments', 'argsRepairedFrom', 'callId', 'category', 'channel',
  'displayName', 'durationMs', 'endedAt', 'errorKind', 'errorMessage', 'id', 'iteration', 'messageId',
  'resultRef', 'resultSummary', 'risk', 'source', 'startedAt', 'status', 'toolName', 'truncated'].sort();
const APPROVAL_KEYS = ['decidedAt', 'decision', 'id', 'status', 'toolCallId', 'toolName'].sort();

function fileAt(rel: string): string {
  return fileURLToPath(new URL(`../${rel}`, import.meta.url));
}

function shapeOf(rel: string): { longLines: number; multiStatementLines: number; longFunctions: number } {
  const text = readFileSync(fileAt(rel), 'utf8');
  const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const lines = text.split('\n').map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l));
  const longLines = lines.filter((l) => l.length > 180).length;
  const stmtLines = new Map<number, number>();
  let longFunctions = 0;
  const fnKinds = [
    ts.isFunctionDeclaration, ts.isFunctionExpression, ts.isArrowFunction,
    ts.isMethodDeclaration, ts.isGetAccessorDeclaration, ts.isSetAccessorDeclaration,
    ts.isConstructorDeclaration,
  ];
  const visit = (node: ts.Node): void => {
    if ('statements' in node && Array.isArray(node.statements)) {
      for (const stmt of node.statements as ts.NodeArray<ts.Statement>) {
        const line = sf.getLineAndCharacterOfPosition(stmt.getStart(sf)).line;
        stmtLines.set(line, (stmtLines.get(line) ?? 0) + 1);
      }
    }
    if (fnKinds.some((fn) => Boolean(fn(node)))) {
      const fn = node as ts.FunctionLikeDeclaration;
      if (fn.body && ts.isBlock(fn.body)) {
        const start = sf.getLineAndCharacterOfPosition(fn.getStart(sf)).line;
        const end = sf.getLineAndCharacterOfPosition(fn.body.end - 1).line;
        if (end - start + 1 > 60) longFunctions += 1;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  const multiStatementLines = [...stmtLines.values()].filter((c) => c > 1).length;
  return { longLines, multiStatementLines, longFunctions };
}

interface Harness {
  db: Db;
  sessions: SessionRepository;
  messages: MessageRepository;
  toolCalls: ToolCallRepository;
  approvals: ApprovalRepository;
  controller: SessionsController;
}

const cleanups: Array<{ db: Db; dir: string }> = [];

function makeHarness(): Harness {
  const dir = mkdtempSync(path.join(tmpdir(), 'codelens-session-slim-'));
  const db = createDb(path.join(dir, 'slim.db'));
  cleanups.push({ db, dir });
  db.exec(SCHEMA_SQL);
  const sessions = new SessionRepository(db);
  const messages = new MessageRepository(db);
  const toolCalls = new ToolCallRepository(db);
  const approvals = new ApprovalRepository(db);
  const controller = new SessionsController(sessions, messages, toolCalls, approvals, {} as never);
  return { db, sessions, messages, toolCalls, approvals, controller };
}

afterEach(() => {
  for (const item of cleanups) {
    item.db.close();
    try {
      rmSync(item.dir, { recursive: true, force: true });
    } catch {
      // best-effort：宿主 safe-delete shim 并发时可能超时，不影响断言结论。
    }
  }
  cleanups.length = 0;
});

function seedSession(h: Harness, deviceToken: string): string {
  return h.sessions.create({
    provider: 'openai',
    model: 'gpt-4o-mini',
    title: '减脂判据',
    deviceTokenHash: sha256Hex(deviceToken),
  }).id;
}

interface CreateResult {
  status: number;
  body: { session: Record<string, unknown>; recoveryCode: string; deviceToken: string };
}

function callCreate(controller: SessionsController, token?: string): CreateResult {
  const req = {
    body: { provider: 'openai', model: 'gpt-4o-mini', title: '减脂判据' },
    header: (name: string) => (name === 'X-Device-Token' ? token : undefined),
  } as unknown as Request;
  let status = 200;
  let body: CreateResult['body'] | undefined;
  const res = {
    status: (code: number) => {
      status = code;
      return res;
    },
    json: (b: unknown) => {
      body = b as CreateResult['body'];
      return res;
    },
  } as unknown as Response;
  controller.create(req, res);
  if (!body) throw new Error('create did not respond');
  return { status, body };
}

function callDetail(controller: SessionsController, id: string, token: string): Record<string, unknown> {
  let body: Record<string, unknown> | undefined;
  const req = {
    params: { id },
    header: (name: string) => (name === 'X-Device-Token' ? token : undefined),
  } as unknown as Request;
  const res = {
    json: (b: unknown) => {
      body = b as Record<string, unknown>;
    },
  } as unknown as Response;
  controller.detail(req, res);
  if (!body) throw new Error('detail did not respond');
  return body;
}

function seedDetail(h: Harness): { id: string; message: MessageRow; call: ToolCallRow; approval: ApprovalRow } {
  const id = seedSession(h, LEGACY_TOKEN);
  h.db.run('UPDATE sessions SET summary = ?, degraded = ? WHERE id = ?', ['{broken', 1, id]);
  const message = h.messages.insert({
    sessionId: id,
    role: 'assistant',
    content: '',
    segmentsJson: '{bad',
    usageJson: JSON.stringify({ promptTokens: 40, completionTokens: 5 }),
  });
  const call = h.toolCalls.insert({
    sessionId: id,
    messageId: message.id,
    callId: 'c1',
    toolName: 'fs.read',
    toolWireName: 'fs_read',
    displayName: '读取',
    category: 'file',
    source: 'builtin',
    risk: 'low',
    approvalMode: 'none',
    channel: 'native',
    iteration: 1,
    argsJson: '{bad',
    argsDigest: 'd1',
  });
  const approval = h.approvals.insert({
    sessionId: id,
    toolCallId: call.id,
    toolName: 'fs.read',
    argsDigest: 'd1',
    challengeTokenHash: 'c1',
    expiresAt: Date.now() + 60000,
  });
  return { id, message, call, approval };
}

describe('静态结构：控制器减脂与下沉', () => {
  it('mapper / service 存在且不含 Express 依赖', () => {
    for (const rel of TARGETS.slice(1, 3)) {
      const text = readFileSync(fileAt(rel), 'utf8');
      expect(text.startsWith('/**')).toBe(true);
      const imports = text.split('\n').filter((l) => /^\s*import\b/.test(l)).join('\n');
      expect(imports).not.toMatch(/\b(express|Request|Response)\b/);
    }
  });

  it('控制器不再定义 publicSession、不再调用 randomBytes', () => {
    const text = readFileSync(fileAt(TARGETS[0]!), 'utf8');
    expect(text).not.toMatch(/function\s+publicSession\b/);
    expect(text).not.toMatch(/randomBytes\s*\(/);
  });

  it('四文件均 ≤300 checker 行且代码形态三项全 0', () => {
    for (const rel of TARGETS) {
      const text = readFileSync(fileAt(rel), 'utf8');
      expect(text.split('\n').length).toBeLessThanOrEqual(300);
      expect(text.startsWith('/**')).toBe(true);
      expect(shapeOf(rel)).toEqual({ longLines: 0, multiStatementLines: 0, longFunctions: 0 });
    }
  });
});

describe('create / detail 行为等价', () => {
  it('create() 带合法旧 dt_ 令牌复用令牌，201 返回完整响应体', () => {
    const h = makeHarness();
    const { status, body } = callCreate(h.controller, LEGACY_TOKEN);
    expect(status).toBe(201);
    expect(Object.keys(body).sort()).toEqual(['deviceToken', 'recoveryCode', 'session']);
    expect(body.deviceToken).toBe(LEGACY_TOKEN);
    expect(body.recoveryCode).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect(Object.keys(body.session).sort()).toEqual(SESSION_KEYS);
    expect(h.sessions.get(body.session.id as string)?.device_token_hash).toBe(sha256Hex(LEGACY_TOKEN));
  });

  it('create() 无令牌签发 CSPRNG dt_ + 24 hex，连续两次不重复', () => {
    const h = makeHarness();
    const a = callCreate(h.controller).body;
    const b = callCreate(h.controller).body;
    expect(a.deviceToken).toMatch(/^dt_[0-9a-f]{24}$/);
    expect(b.deviceToken).toMatch(/^dt_[0-9a-f]{24}$/);
    expect(a.deviceToken).not.toBe(b.deviceToken);
    expect(a.recoveryCode).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
  });

  it('detail() 返回精确字段集合、usage 聚合与坏 JSON 降级', () => {
    const h = makeHarness();
    const seeded = seedDetail(h);
    const body = callDetail(h.controller, seeded.id, LEGACY_TOKEN);
    expect(Object.keys(body).sort()).toEqual(['approvals', 'messages', 'session', 'toolCalls', 'usage']);
    expect(Object.keys(body.session as object).sort()).toEqual(SESSION_KEYS);
    expect(Object.keys((body.messages as unknown[])[0] as object).sort()).toEqual(MESSAGE_KEYS);
    expect(Object.keys((body.toolCalls as unknown[])[0] as object).sort()).toEqual(TOOL_CALL_KEYS);
    expect(Object.keys((body.approvals as unknown[])[0] as object).sort()).toEqual(APPROVAL_KEYS);
    expect(body.usage).toEqual({ promptTokens: 40, completionTokens: 5, totalTokens: 45 });
    expect((body.toolCalls as Array<{ messageId: string | null }>)[0]?.messageId).toBe(seeded.message.id);
    expect((body.messages as Array<{ segments: unknown }>)[0]?.segments).toBeNull();
    expect((body.toolCalls as Array<{ arguments: unknown }>)[0]?.arguments).toBeNull();
    expect(buildSessionDetail).toBeTypeOf('function');
    expect(buildSessionDetail.length).toBe(4);
    expect(createSessionForDevice).toBeTypeOf('function');
  });

  it('publicSession 与视图映射逐字段等价且不因坏 JSON 抛出', () => {
    const h = makeHarness();
    const seeded = seedDetail(h);
    const dto = publicSession(h.sessions.get(seeded.id)!);
    expect(Object.keys(dto).sort()).toEqual(SESSION_KEYS);
    expect(dto.summary).toBe('{broken');
    expect(dto.channelMode).toBe('auto');
    expect(dto.degraded).toBe(true);
    expect(dto.title).toBe('减脂判据');
    expect(toMessageView(seeded.message).segments).toBeNull();
    expect(toToolCallView(seeded.call).arguments).toBeNull();
    expect(toApprovalView(seeded.approval).toolCallId).toBe(seeded.call.id);
  });
});

describe('mapper 坏 JSON 容错', () => {
  it('safeParseSummary / safeParseJson 对坏 JSON 降级而非抛出', () => {
    expect(safeParseSummary(null)).toBeNull();
    expect(safeParseSummary('{broken')).toBe('{broken');
    expect(safeParseSummary('{"at":1,"text":"摘要"}')).toEqual({ at: 1, text: '摘要' });
    expect(safeParseSummary('{"foo":1}')).toBe('{"foo":1}');
    expect(safeParseJson(null)).toBeNull();
    expect(safeParseJson('{broken')).toBeNull();
    expect(safeParseJson('{"a":1}')).toEqual({ a: 1 });
  });
});
