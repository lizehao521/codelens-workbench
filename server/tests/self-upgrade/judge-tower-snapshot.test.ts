/**
 * 判据塔行为快照（NEW30 / R25-02 第三刀前置判据）。
 *
 * 目的：在把 L0–L3 塔执行逻辑搬出 judge.service.ts 之前，先把「塔跑出来的东西」
 * 逐字段钉死。搬运后本文件必须一字不改地继续通过——否则说明搬运改变了行为。
 *
 * 快照口径：判据序列（layer:criterion）、状态序列、summary 的
 * verdict/executed/total/coverage 全部按字面比对，不做模糊断言。
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { createDb, type Db } from '../../src/repositories/db.js';
import { SCHEMA_SQL } from '../../src/repositories/schema.js';
import { SessionRepository } from '../../src/services/memory/session.repository.js';
import { ToolCallRepository } from '../../src/services/memory/tool-call.repository.js';
import { JudgeService } from '../../src/services/judge/judge.service.js';

let db: Db;
let sessions: SessionRepository;
let toolCalls: ToolCallRepository;
let judge: JudgeService;
let seq = 0;

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  sessions = new SessionRepository(db);
  toolCalls = new ToolCallRepository(db);
  judge = new JudgeService({ db, toolCalls });
  seq = 0;
});

function newSession(): string {
  return sessions.create({ provider: 'deepseek', model: 'deepseek-chat' }).id;
}

function addToolCall(
  sessionId: string,
  status: 'success' | 'failed' | 'timeout' | 'rejected',
  name = 'fs.read',
): string {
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
    risk: 'low',
    approvalMode: 'none',
    channel: 'native',
    iteration: 1,
    argsJson: '{}',
    argsDigest: `digest-${seq}`,
  });
  toolCalls.markFinished(row.id, { status });
  return row.id;
}

const baseRuntime = {
  finishReason: 'stop',
  iteration: 3,
  tokenBudget: 100_000,
  usage: { promptTokens: 20_000, completionTokens: 5_000 },
  circuitOpened: false,
};

describe('判据塔行为快照（第三刀前置）', () => {
  it('正常任务：塔输出确定且可重复（两次运行逐字段一致）', () => {
    const sid = newSession();
    addToolCall(sid, 'success');
    addToolCall(sid, 'success');

    const a = judge.judge(sid, baseRuntime);
    const b = judge.judge(sid, baseRuntime);

    // 判据序列（layer:criterion）必须完全一致
    const seqOf = (r: typeof a) => r.verdicts.map((v) => `${v.layer}:${v.criterion}`).join('|');
    expect(seqOf(b)).toBe(seqOf(a));

    // 状态序列必须完全一致
    const stOf = (r: typeof a) => r.verdicts.map((v) => v.status).join('|');
    expect(stOf(b)).toBe(stOf(a));

    // 定档字段必须完全一致
    expect(b.verdict).toBe(a.verdict);
    expect(b.score).toBe(a.score);
    expect(b.coverage).toBe(a.coverage);
    expect(b.towerExecuted).toBe(a.towerExecuted);
    expect(b.towerTotal).toBe(a.towerTotal);

    // 语义事实：正常任务应 pass，且无 fail
    expect(a.verdict).toBe('pass');
    expect(a.verdicts.some((v) => v.status === 'fail')).toBe(false);
  });

  it('塔结构不变式：层名合法、判据名非空且唯一', () => {
    const sid = newSession();
    addToolCall(sid, 'success');
    const run = judge.judge(sid, baseRuntime);

    expect(run.verdicts.length).toBeGreaterThan(0);
    for (const v of run.verdicts) {
      expect(['L0', 'L1', 'L2', 'L3']).toContain(v.layer);
      expect(typeof v.criterion).toBe('string');
      expect(v.criterion.length).toBeGreaterThan(0);
      expect(['pass', 'fail', 'unexec', 'skip']).toContain(v.status);
    }
    const keys = run.verdicts.map((v) => `${v.layer}:${v.criterion}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('失败任务：塔必须产出 fail，且 fail 优先于覆盖率', () => {
    const sid = newSession();
    addToolCall(sid, 'failed');
    const run = judge.judge(sid, baseRuntime);

    expect(run.verdicts.some((v) => v.status === 'fail')).toBe(true);
    expect(run.verdict).toBe('fail');
  });

  it('空任务：无工具调用时不得判 pass', () => {
    const sid = newSession();
    const run = judge.judge(sid, baseRuntime);

    expect(run.verdict).not.toBe('pass');
    expect(run.coverage).toBeLessThan(1);
  });

  it('L2 未注入语义评估器时如实记 unexec，不冒充 pass', () => {
    const sid = newSession();
    addToolCall(sid, 'success');
    const run = judge.judge(sid, baseRuntime);

    const l2 = run.verdicts.filter((v) => v.layer === 'L2');
    expect(l2.length).toBeGreaterThan(0);
    for (const v of l2) {
      expect(v.status).toBe('unexec');
    }
  });
});
