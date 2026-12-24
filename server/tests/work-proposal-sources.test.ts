/**
 * B｜工作提案生成器升级：三个新源（run-health / tool-health / token-trend） / 去重。
 *
 * （伪待办判据与 scanBacklog 的过滤另在 work-proposal-residue.test.ts —— 守 300 行棘轮。）
 *
 * 覆盖：
 *   1. 来源枚举含新三源，老的 backlog-open / plan-active 仍在；
 *   2. 三新源各有阈值与数字证据（why 带数字）、title 只写模式身份（数字变了不产新提案）；
 *   3. 同批候选去重（dedupCandidates）；
 *   4. generate() 全量：四源一起出提案，第二轮全判重复；数字变化仍去重（唯一索引靠 title）。
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL, applyMigrations } from '../src/repositories/schema.js';
import { WorkProposalRepository } from '../src/repositories/work-proposal.repository.js';
import { SessionRepository } from '../src/services/memory/session.repository.js';
import { PROPOSAL_SOURCES, WorkProposalService } from '../src/services/work/work-proposal.service.js';
import { dedupCandidates } from '../src/services/work/work-proposal.residue.js';
import {
  RUN_MIN_FAILURE,
  scanRunHealth,
  scanTokenTrend,
  scanToolHealth,
} from '../src/services/work/work-proposal.signals.js';
import type { ProactiveRunner } from '../src/services/proactive/proactive-runner.service.js';

const DAY = 86_400_000;

let dir: string;
let db: Db;
let repo: WorkProposalRepository;
let sessions: SessionRepository;
let backlogPath: string;
let service: WorkProposalService;

const mockRunner: ProactiveRunner = {
  async start() {
    return { sessionId: 'session-1', started: true };
  },
};

/** 本地日的正午（避开日界，稳落同一天）。 */
function noonOf(daysOffset: number): number {
  const d = new Date(Date.now());
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + daysOffset);
  return d.getTime();
}

function writeBacklog(entries: unknown[]): void {
  writeFileSync(backlogPath, JSON.stringify({ entries }, null, 2), 'utf8');
}

function entry(
  id: string,
  status: string,
  symptom: string,
  opts: { at?: number; defectsCount?: number; location?: string | null } = {},
): unknown {
  const at = opts.at ?? Date.now();
  const count = opts.defectsCount ?? 1;
  const defets: Array<Record<string, string>> = [];
  for (let i = 0; i < count; i += 1) {
    const d: Record<string, string> = { id: `${id}-d${String(i)}`, source: 'rejected_tool', severity: 'low', symptom };
    if (opts.location !== null) d.location = opts.location ?? 'fs.write';
    defets.push(d);
  }
  return { id, status, createdAt: at, updatedAt: at, defects: defets };
}

function addRun(runId: string, status: string, finishReason: string, startedAt: number): void {
  db.run(
    `INSERT INTO agent_runs (run_id, session_id, status, provider, model, channel, state_json, report_json, started_at, ended_at)
     VALUES (?, ?, ?, 'custom', 'm', 'auto', ?, '{}', ?, ?)`,
    [runId, 'sess-x', status, JSON.stringify({ finishReason }), startedAt, startedAt + 1000],
  );
}

function addToolCall(id: string, toolName: string, status: string, createdAt: number): void {
  db.run(
    `INSERT INTO tool_calls (id, session_id, call_id, tool_name, tool_wire_name, display_name,
        category, source, risk, approval_mode, channel, created_at, status)
     VALUES (?, ?, ?, ?, ?, ?, 'compute', 'builtin', 'low', 'none', 'native', ?, ?)`,
    [id, sessionId, `call-${id}`, toolName, toolName, toolName, createdAt, status],
  );
}

function addMessage(id: string, tokens: number, createdAt: number, seq: number): void {
  db.run(
    `INSERT INTO messages (id, session_id, seq, role, content, tokens, created_at)
     VALUES (?, ?, ?, 'assistant', 'x', ?, ?)`,
    [id, sessionId, seq, tokens, createdAt],
  );
}

let sessionId: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'codelens-proposal-sources-'));
  db = createDb(path.join(dir, 'sources.db'));
  db.exec(SCHEMA_SQL);
  applyMigrations(db);
  repo = new WorkProposalRepository(db);
  sessions = new SessionRepository(db);
  backlogPath = path.join(dir, 'backlog.json');
  sessionId = sessions.create({ provider: 'openai', model: 'gpt-4o-mini' }).id;
  service = new WorkProposalService({ repo, db, runner: mockRunner, backlogPath, env: {} });
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('新源：run-health / tool-health / token-trend', () => {
  it('来源枚举含新三源（老的 backlog-open / plan-active 仍在）', () => {
    for (const source of ['backlog-open', 'plan-active', 'run-health', 'tool-health', 'token-trend']) {
      expect(PROPOSAL_SOURCES.includes(source)).toBe(true);
    }
  });

  it('run-health：同模式 >= RUN_MIN_FAILURE 次 → 一条提案，why 带数字，title 只写模式身份', () => {
    const now = noonOf(0);
    addRun('r1', 'aborted', 'aborted', now - 3 * DAY);
    addRun('r2', 'aborted', 'aborted', now - 2 * DAY);
    addRun('r3', 'aborted', 'aborted', now - 1 * DAY);
    addRun('r4', 'error', 'stream_interrupted', now - DAY);
    addRun('r5', 'ok', 'done', now);
    const candidates = scanRunHealth(db, { now });
    expect(candidates).toHaveLength(1);
    expect(candidates[0].source).toBe('run-health');
    expect(candidates[0].title).toBe('run 健康：aborted / finishReason=aborted 反复失败');
    expect(candidates[0].why).toContain('出现 3 次');
    expect(candidates[0].why).toContain('5 次 run');
  });

  it('run-health：同模式只出现 1 次（< 阈值）→ 不出提案；窗外的不算', () => {
    const now = noonOf(0);
    addRun('r1', 'error', 'stream_interrupted', now - DAY);
    addRun('r2', 'error', 'stream_interrupted', now - 60 * DAY); // 窗外
    expect(scanRunHealth(db, { now })).toHaveLength(0);
    expect(RUN_MIN_FAILURE).toBe(2);
  });

  it('run-health：窗口内超过统计上限（50）→ why 报窗口总数并注明截断，不把 50 说成窗口总量（R20-C4）', () => {
    const now = noonOf(0);
    for (let i = 0; i < 58; i += 1) addRun(`ok-${i}`, 'ok', 'done', now - 1000 - i);
    addRun('ab1', 'aborted', 'aborted', now - 10);
    addRun('ab2', 'aborted', 'aborted', now - 5);
    const candidates = scanRunHealth(db, { now });
    expect(candidates).toHaveLength(1);
    expect(candidates[0].why).toContain('共 60 次 run');
    expect(candidates[0].why).toContain('仅最近 50 次参与聚合');
    // 反向：旧口径把「近 14 天 60 次」误报成「近 14 天 50 次 run 里」。
    expect(candidates[0].why).not.toContain('近 14 天 50 次 run 里');
  });

  it('run-health：未越上限时不加截断注记（普通路径读数逐字不变）', () => {
    const now = noonOf(0);
    addRun('r1', 'aborted', 'aborted', now - 1000);
    addRun('r2', 'aborted', 'aborted', now - 500);
    const c = scanRunHealth(db, { now });
    expect(c).toHaveLength(1);
    expect(c[0].why).toContain('近 14 天 2 次 run 里');
    expect(c[0].why).not.toContain('参与聚合');
  });

  it('tool-health：调用量够且失败率越线 → 提案（why 带 25.0%）；量不够不提案', () => {
    const now = noonOf(0);
    const at = now - 1000;
    addToolCall('t1', 'code.search', 'success', at);
    addToolCall('t2', 'code.search', 'success', at + 1);
    addToolCall('t3', 'code.search', 'success', at + 2);
    addToolCall('t4', 'code.search', 'timeout', at + 3);
    addToolCall('t5', 'fs.read', 'timeout', at + 4); // 只有 1 次调用 → 不足为凭
    addToolCall('t6', 'web.search', 'success', at + 5);
    addToolCall('t7', 'web.search', 'success', at + 6);
    addToolCall('t8', 'web.search', 'success', at + 7);
    addToolCall('t9', 'web.search', 'success', at + 8);
    const candidates = scanToolHealth(db, { now });
    expect(candidates).toHaveLength(1);
    expect(candidates[0].title).toBe('工具健康：code.search 失败率偏高');
    expect(candidates[0].why).toContain('25.0%');
    expect(candidates[0].why).toContain('timeout 1 次');
  });

  it('token-trend：两天的日报量峰/均越线 → 提案；只有一天不出（无对比）', () => {
    const now = noonOf(0);
    addMessage('m1', 500, noonOf(-2), 1);
    addMessage('m2', 500, noonOf(-1), 2);
    addMessage('m3', 5000, noonOf(0), 3);
    const candidates = scanTokenTrend(db, { now });
    expect(candidates).toHaveLength(1);
    expect(candidates[0].source).toBe('token-trend');
    expect(candidates[0].why).toContain('5000 tokens');
    expect(candidates[0].why).toContain('峰/均 10×');
  });

  it('token-trend：用量平缓或低于最小量 → 不提案', () => {
    const now = noonOf(0);
    addMessage('m1', 300, noonOf(-1), 1);
    addMessage('m2', 400, noonOf(0), 2);
    expect(scanTokenTrend(db, { now })).toHaveLength(0);
  });
});

describe('去重（同批 + 落库）', () => {
  it('dedupCandidates：同 source+title 收一条；不同 source 同题各留一条', () => {
    const out = dedupCandidates([
      { source: 'run-health', title: 'T', why: 'a' },
      { source: 'run-health', title: 'T', why: 'b' },
      { source: 'tool-health', title: 'T', why: 'c' },
    ]);
    expect(out).toHaveLength(2);
    expect(out[0].why).toBe('a');
  });

  it('generate 全量：四源一起出提案；第二轮全判重复；证据数字变了仍去重', () => {
    const now = noonOf(0);
    addRun('r1', 'aborted', 'aborted', now - 3 * DAY);
    addRun('r2', 'aborted', 'aborted', now - 2 * DAY);
    addToolCall('t1', 'code.search', 'success', now - 100);
    addToolCall('t2', 'code.search', 'success', now - 90);
    addToolCall('t3', 'code.search', 'timeout', now - 80);
    addMessage('m1', 500, noonOf(-1), 1);
    addMessage('m2', 5000, noonOf(0), 2);
    writeBacklog([
      entry('b-env', 'candidate', 'Run 错误: 无法连接上游（127.0.0.1:1719）：fetch failed'),
      entry('b-real', 'candidate', '工具 fs.write 被安全网关拒绝', { defectsCount: 79 }),
    ]);
    const first = service.generate();
    const sources = first.created.map((p) => p.source).sort();
    expect(sources).toEqual(['backlog-open', 'run-health', 'token-trend', 'tool-health']);
    expect(first.created.every((p) => p.status === 'pending')).toBe(true);

    const second = service.generate();
    expect(second.created).toHaveLength(0);
    expect(second.duplicated).toBe(4);

    // 证据数字变了（新增 2 次同模式失败）：title 不含数字 → 仍判重复，不产新提案
    addRun('r3', 'aborted', 'aborted', now - DAY);
    addRun('r4', 'aborted', 'aborted', now - 1000);
    const third = service.generate();
    expect(third.created).toHaveLength(0);
    expect(repo.list('pending')).toHaveLength(4);
  });
});
