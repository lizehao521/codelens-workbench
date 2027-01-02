/**
 * 轮 1 判据：判据塔证据面的「时间窗」与「开关可达性」。
 *
 * 守两条不变式（对应 RSI-REVIEW-LOG-NEW42 轮 1 的 A-1 / A-2 / B-1）：
 *
 *  1. **开关必须可被打开**（A-1）。旧实现把 `RSI_RELEASE_FLAG` 写死成
 *     `/workspace/codelens/server/workspace/...`，在仓库不在该绝对路径的部署上
 *     `existsSync` 恒 false ⇒ `generationStart` / `releaseCriteria` / RSI 更新路径
 *     三者同时恒关。机制存在但不可达 = 装饰。本文件钉死「落点在 server 根内」
 *     且「文件出现即 ON」。
 *
 *  2. **approvals 与 toolCalls 必须同一时间窗**（B-1 / A-2）。旧实现 approvals
 *     只按 session_id 取全会话，toolCalls 按 run 起点过滤：同一份证据快照里
 *     两条判据读两个时间窗，`approval.friction` 在长会话里永远读历史累计拒绝率，
 *     且 `decided.length === 0 → unexec` 这条 C4 诚实分支几乎不可达。
 *
 * 诚实标注：第 2 条只覆盖「开关打开」这一支；开关 OFF 时两者都取全量，
 * 此时口径一致但都不是 run 级 —— 这是受控发布的既有语义，不在本文件断言范围。
 */

import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { SessionRepository } from '../src/services/memory/session.repository.js';
import { ToolCallRepository } from '../src/services/memory/tool-call.repository.js';
import {
  collectEvidence,
  currentEvidenceDigest,
  evidenceApprovals,
  evidenceToolCalls,
} from '../src/services/judge/judge.evidence.js';
import { evidenceDigestOf } from '../src/services/judge/replay.js';
import { approvalFriction, DEFAULT_L0_THRESHOLDS } from '../src/services/judge/criteria.js';
import {
  RSI_RELEASE_FLAG,
  rsiReleaseOn,
  generationStart,
} from '../src/services/rsi/controlled-release.js';

let db: Db;
let sessions: SessionRepository;
let toolCalls: ToolCallRepository;
let deps: { db: Db; toolCalls: ToolCallRepository };
let seq = 0;

const tmpRoot = mkdtempSync(path.join(tmpdir(), 'codelens-flag-'));
const flagOn = path.join(tmpRoot, 'controlled-release.flag');
const flagOff = path.join(tmpRoot, 'absent.flag');
writeFileSync(flagOn, '');

afterAll(() => {
  rmSync(tmpRoot, { recursive: true, force: true });
});

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  sessions = new SessionRepository(db);
  toolCalls = new ToolCallRepository(db);
  deps = { db, toolCalls };
});

function newSession(): string {
  return sessions.create({ provider: 'deepseek', model: 'deepseek-chat' }).id;
}

function addToolCall(sessionId: string, name = 'fs.write'): string {
  seq += 1;
  const row = toolCalls.insert({
    sessionId,
    messageId: null,
    callId: `call-${seq}`,
    toolName: name,
    toolWireName: name,
    displayName: name,
    category: 'file',
    source: 'builtin',
    risk: 'medium',
    approvalMode: 'hard',
    channel: 'native',
    iteration: 1,
    argsJson: '{}',
    argsDigest: `digest-${seq}`,
  });
  toolCalls.markFinished(row.id, { status: 'success' });
  return row.id;
}

function addApproval(
  sessionId: string,
  toolCallId: string,
  decision: 'allow_once' | 'reject',
  createdAt: number,
): void {
  seq += 1;
  db.run(
    `INSERT INTO approvals (id, session_id, tool_call_id, tool_name, args_digest, challenge_token_hash,
                            status, decision, expires_at, decided_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'decided', ?, ?, ?, ?)`,
    [`ap-${seq}`, sessionId, toolCallId, 'fs.write', 'd', 'h', decision, createdAt + 1000, createdAt, createdAt],
  );
}

const baseRuntime = {
  finishReason: 'stop',
  iteration: 2,
  tokenBudget: 100_000,
  usage: { promptTokens: 1_000, completionTokens: 500 },
  circuitOpened: false,
};

// ── A-1：开关可达性 ────────────────────────────────────────────────────────

describe('A-1 · 受控发布开关必须可被打开（不得写死外部绝对路径）', () => {
  it('落点在 server 根内，不是外部绝对路径', () => {
    expect(path.isAbsolute(RSI_RELEASE_FLAG)).toBe(true);
    // FIX: 旧断言用前缀 `/workspace/codelens` 判定，属于环境耦合——本仓库克隆到
    // `/workspace/codelens-workbench` 时，合法的动态路径也以该前缀开头，会误报。
    // 改为精确判定「不等于旧硬编码常量本身」；「落在 server 根内」由下面两条断言保证。
    expect(RSI_RELEASE_FLAG).not.toBe(
      '/workspace/codelens/server/workspace/.runtime_view/controlled-release.flag',
    );
    // 必须落在 <server>/workspace/.runtime_view/ 下
    expect(RSI_RELEASE_FLAG.split(path.sep).slice(-3).join('/')).toBe(
      'workspace/.runtime_view/controlled-release.flag',
    );
    // 且该路径的父目录链必须能由仓库推导出来（含 server 段）
    expect(RSI_RELEASE_FLAG.split(path.sep)).toContain('server');
  });

  it('文件出现即 ON，缺席即 OFF', () => {
    expect(rsiReleaseOn(flagOn)).toBe(true);
    expect(rsiReleaseOn(flagOff)).toBe(false);
  });

  it('generationStart 随开关切换：ON 返回起点，OFF 返回 undefined', () => {
    expect(generationStart(1_700_000_000_000, flagOn)).toBe(1_700_000_000_000);
    expect(generationStart(1_700_000_000_000, flagOff)).toBeUndefined();
  });
});

// ── B-1：approvals 的 run 边界 ─────────────────────────────────────────────

describe('B-1 · approvals 证据必须与 toolCalls 同一时间窗', () => {
  it('开关打开时只取 run 起点之后的审批', () => {
    const sid = newSession();
    const tc = addToolCall(sid);
    const runStart = 1_700_000_000_000;
    // run 之前：两次被拒（历史噪声）
    addApproval(sid, tc, 'reject', runStart - 5_000);
    addApproval(sid, tc, 'reject', runStart - 4_000);
    // run 之内：一次放行
    addApproval(sid, tc, 'allow_once', runStart + 1_000);

    const scoped = evidenceApprovals(deps, sid, runStart, flagOn);
    expect(scoped).toHaveLength(1);
    expect(scoped[0].decision).toBe('allow_once');
  });

  it('开关关闭时保持既有口径（全会话），不偷偷改变默认行为', () => {
    const sid = newSession();
    const tc = addToolCall(sid);
    const runStart = 1_700_000_000_000;
    addApproval(sid, tc, 'reject', runStart - 5_000);
    addApproval(sid, tc, 'allow_once', runStart + 1_000);

    expect(evidenceApprovals(deps, sid, runStart, flagOff)).toHaveLength(2);
  });

  it('run 内无审批但会话有历史拒绝 → 判据必须是 unexec，不是 0% 假绿', () => {
    const sid = newSession();
    const tc = addToolCall(sid);
    const runStart = 1_700_000_000_000;
    addApproval(sid, tc, 'reject', runStart - 5_000);
    addApproval(sid, tc, 'reject', runStart - 4_000);

    const scoped = evidenceApprovals(deps, sid, runStart, flagOn);
    const verdict = approvalFriction(
      {
        sessionId: sid,
        finishReason: 'stop',
        iteration: 1,
        tokenBudget: 1_000,
        usage: { promptTokens: 0, completionTokens: 0 },
        toolCalls: [],
        approvals: scoped,
        circuitOpened: false,
      },
      DEFAULT_L0_THRESHOLDS,
    );
    expect(verdict.status).toBe('unexec');
  });

  it('toolCalls 与 approvals 在开关打开时取同一 run 窗口', () => {
    const sid = newSession();
    const runStart = 1_700_000_000_000;
    const tc = addToolCall(sid);
    addApproval(sid, tc, 'allow_once', runStart + 1_000);
    addApproval(sid, tc, 'reject', runStart - 5_000);

    const calls = evidenceToolCalls(deps, sid, runStart, flagOn);
    const approvals = evidenceApprovals(deps, sid, runStart, flagOn);
    // 同一个 start 必须同时作用于两侧：run 内 1 条工具调用、1 条审批
    expect(calls).toHaveLength(1);
    expect(approvals).toHaveLength(1);
  });
});

// ── 退出码 join：sys.exec 的 inline_preview → exit_code ─────────────────────

describe('evidenceToolCalls · sys.exec 退出码 join（R150 补覆盖）', () => {
  function addExecCall(sid: string, preview: string | null): string {
    const id = addToolCall(sid, 'sys.exec');
    seq += 1;
    db.run(
      `INSERT INTO tool_results (id, tool_call_id, inline_preview, bytes, truncated, created_at)
       VALUES (?, ?, ?, ?, 0, ?)`,
      [`tr-${seq}`, id, preview, preview ? preview.length : 0, 1_700_000_000_000 + seq],
    );
    return id;
  }

  it('数字 exitCode 透传（含 0）；非数字 / 坏 JSON / 空 preview 回落 undefined，不冒充 0', () => {
    const ok = newSession();
    addExecCall(ok, '{"exitCode":3}');
    expect(evidenceToolCalls(deps, ok)[0].exit_code).toBe(3);

    const zero = newSession();
    addExecCall(zero, '{"exitCode":0}');
    expect(evidenceToolCalls(deps, zero)[0].exit_code).toBe(0);

    const str = newSession();
    addExecCall(str, '{"exitCode":"3"}');
    expect(evidenceToolCalls(deps, str)[0].exit_code).toBeUndefined();

    const bad = newSession();
    addExecCall(bad, 'not-json');
    expect(evidenceToolCalls(deps, bad)[0].exit_code).toBeUndefined();

    const empty = newSession();
    addExecCall(empty, null);
    expect(evidenceToolCalls(deps, empty)[0].exit_code).toBeUndefined();
  });

  it('非 sys.exec 调用不参与 join（无 exit_code 字段）', () => {
    const sid = newSession();
    addToolCall(sid, 'fs.write');
    const calls = evidenceToolCalls(deps, sid);
    expect(calls).toHaveLength(1);
    expect(calls[0].exit_code).toBeUndefined();
  });
});

// ── A-2：两个调用点同口径 ──────────────────────────────────────────────────

describe('A-2 · collectEvidence 与 currentEvidenceDigest 必须同口径', () => {
  it('同一会话下两侧 digest 相等（任一侧改口径即红）', () => {
    const sid = newSession();
    const tc = addToolCall(sid);
    addApproval(sid, tc, 'reject', 1_700_000_000_000);
    addApproval(sid, tc, 'allow_once', 1_700_000_001_000);

    const evidence = collectEvidence(deps, sid, baseRuntime);
    const expected = evidenceDigestOf({
      toolCalls: evidence.toolCalls,
      approvals: evidence.approvals,
      semantic: null,
    });

    // snapshot 为 null ⇒ 两侧都走「无 run 起点」分支，映射必须逐字段一致
    expect(currentEvidenceDigest(deps, sid, null)).toBe(expected);
  });

  it('历史审批变化会改变 digest（证明 approvals 真的进了 digest 输入）', () => {
    const sid = newSession();
    const tc = addToolCall(sid);
    addApproval(sid, tc, 'reject', 1_700_000_000_000);
    const before = currentEvidenceDigest(deps, sid, null);

    addApproval(sid, tc, 'allow_once', 1_700_000_002_000);
    const after = currentEvidenceDigest(deps, sid, null);

    expect(after).not.toBe(before);
  });
});
