/**
 * B｜自生工作提案（Work Proposals）—— 生成去重 / 状态流转 / approve 触发（mock）/ 预算闸。
 *
 * 判据覆盖（规格「B 验收」）：
 *   1. 有 open（或真实账本的 candidate/agent_actionable）的 backlog 条目 → generate 产出 pending 提案；
 *   2. 重复 generate 不产生重复（同 source+title 去重）；
 *   3. reject → pending 列表消失，且下一轮 generate 不会把它复活；
 *   4. approve → 触发 runner（创建会话 + run），状态 approved；非 pending 再 approve → 409；
 *   5. 预算超限 → approve 拒绝（429），状态保持 pending、runner 不被调用；
 *   6. runner 未启动 → 回滚 pending（不卡在「已批准但什么都没发生」）；
 *   7. 路由：GET list(?status=) / POST generate / approve / reject；非法 status → 400。
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL, applyMigrations } from '../src/repositories/schema.js';
import { WorkProposalRepository } from '../src/repositories/work-proposal.repository.js';
import { RoutineRepository } from '../src/repositories/routine.repository.js';
import { MessageRepository } from '../src/services/memory/message.repository.js';
import { SessionRepository } from '../src/services/memory/session.repository.js';
import { WorkProposalService, scanBacklog } from '../src/services/work/work-proposal.service.js';
import { RoutineService } from '../src/services/routine/routine.service.js';
import { seedBuiltinScanRoutine } from '../src/services/proactive/proactive-wiring.js';
import { WorkProposalController } from '../src/controllers/work-proposal.controller.js';
import { createProposalsRoutes } from '../src/routes/proposals.routes.js';
import { errorHandler } from '../src/middlewares/error-handler.js';
import { ProactiveAgentRunner } from '../src/services/proactive/proactive-runner.service.js';
import type { ProactiveRunner, ProactiveRunRequest } from '../src/services/proactive/proactive-runner.service.js';

let dir: string;
let db: Db;
let repo: WorkProposalRepository;
let sessions: SessionRepository;
let messages: MessageRepository;
let backlogPath: string;
let runnerCalls: ProactiveRunRequest[];
let failNextStart: string | null;
let throwNextStart: string | null;
let service: WorkProposalService;

const mockRunner: ProactiveRunner = {
  async start(req) {
    runnerCalls.push(req);
    if (throwNextStart) {
      const boom = throwNextStart;
      throwNextStart = null;
      throw new Error(boom);
    }
    if (failNextStart) {
      const error = failNextStart;
      failNextStart = null;
      return { sessionId: '', started: false, error };
    }
    return { sessionId: `session-${runnerCalls.length}`, started: true };
  },
};

function writeBacklog(entries: unknown[]): void {
  writeFileSync(backlogPath, JSON.stringify({ entries }, null, 2), 'utf8');
}

function openBacklogEntry(id: string, status: string, symptom = '工具 fs.write 被安全网关拒绝'): unknown {
  return {
    id,
    status,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    defects: [{ id: `${id}-d1`, source: 'rejected_tool', severity: 'low', symptom, location: 'fs.write' }],
  };
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'codelens-proposals-'));
  db = createDb(path.join(dir, 'proposals.db'));
  db.exec(SCHEMA_SQL);
  applyMigrations(db);
  repo = new WorkProposalRepository(db);
  sessions = new SessionRepository(db);
  messages = new MessageRepository(db);
  backlogPath = path.join(dir, 'backlog.json');
  runnerCalls = [];
  failNextStart = null;
  throwNextStart = null;
  service = new WorkProposalService({ repo, db, runner: mockRunner, backlogPath, env: {} });
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('生成（jobs：backlog-open / plan-active）', () => {
  it('open 的 backlog 条目 → 产出 pending 提案（待批，不自动执行）', () => {
    writeBacklog([openBacklogEntry('b1', 'open'), openBacklogEntry('b2', 'done')]);
    const result = service.generate();
    expect(result.created).toHaveLength(1);
    const [proposal] = result.created;
    expect(proposal.status).toBe('pending');
    expect(proposal.source).toBe('backlog-open');
    expect(proposal.title).toContain('b1');
    expect(proposal.why).toContain('1 条缺陷');
    // 硬闸 1：generate 绝不触发 run
    expect(runnerCalls).toHaveLength(0);
    // done 的条目不算待办
    expect(service.list('pending').every((p) => !p.title.includes('b2'))).toBe(true);
  });

  it('真实账本口径：candidate / agent_actionable 也算未收口', () => {
    writeBacklog([
      openBacklogEntry('c1', 'candidate'),
      openBacklogEntry('c2', 'agent_actionable'),
      openBacklogEntry('c3', 'human_only'),
    ]);
    const result = service.generate();
    const titles = result.created.map((p) => p.title).join('|');
    expect(titles).toContain('c1');
    expect(titles).toContain('c2');
    expect(titles).not.toContain('c3');
  });

  it('重复 generate 不产生重复（同 source+title 去重）', () => {
    writeBacklog([openBacklogEntry('b1', 'open')]);
    const first = service.generate();
    expect(first.created).toHaveLength(1);
    const second = service.generate();
    expect(second.created).toHaveLength(0);
    expect(second.duplicated).toBe(1);
    expect(service.list('pending')).toHaveLength(1);
  });

  it('agent_plans 里的非终态计划 → 提案；终态（done/cancelled）不入', () => {
    const session = sessions.create({ provider: 'openai', model: 'gpt-4o-mini' });
    db.run(
      `INSERT INTO agent_plans (id, session_id, run_id, title, status, steps_json, created_at, updated_at)
       VALUES ('p-run', ?, NULL, '迁移到新网关', 'running', '[]', 1, 3),
              ('p-done', ?, NULL, '已完成的计划', 'done', '[]', 1, 2),
              ('p-draft', ?, NULL, '草稿计划', 'draft', '[]', 1, 1)`,
      [session.id, session.id, session.id],
    );
    const result = service.generate();
    const sources = result.created.map((p) => p.source);
    expect(sources).toEqual(['plan-active', 'plan-active']);
    const plans = result.created.map((p) => p.title).join('|');
    expect(plans).toContain('迁移到新网关');
    expect(plans).toContain('草稿计划');
    expect(plans).not.toContain('已完成的计划');
  });

  it('单次扫描每个 job 最多新建 MAX_PER_SCAN 条，下一轮继续推进', () => {
    const entries = Array.from({ length: 12 }, (_, i) =>
      openBacklogEntry(`b${String(i).padStart(2, '0')}`, 'open', `症状-${i}`),
    );
    writeBacklog(entries);
    const first = service.generate();
    expect(first.created).toHaveLength(10);
    const second = service.generate();
    expect(second.created).toHaveLength(2);
    expect(service.list('pending')).toHaveLength(12);
  });

  it('backlog 文件缺失 / 损坏 → 空候选，不抛错', () => {
    expect(scanBacklog(path.join(dir, 'nope.json'))).toEqual([]);
    writeFileSync(backlogPath, '{not json', 'utf8');
    expect(scanBacklog(backlogPath)).toEqual([]);
    expect(service.generate()).toMatchObject({ created: [], scanned: 0 });
  });
});

describe('状态流转（pending → approved / rejected）', () => {
  it('reject → 不在 pending 列表，且不会被下一轮扫描复活', async () => {
    writeBacklog([openBacklogEntry('b1', 'open')]);
    const [proposal] = service.generate().created;
    const rejected = service.reject(proposal.id);
    expect(rejected.status).toBe('rejected');
    expect(rejected.decidedAt).toBeTypeOf('number');
    expect(service.list('pending')).toHaveLength(0);
    expect(service.list('rejected')).toHaveLength(1);
    // 再扫：同 key 已存在（rejected 行），不复活
    const again = service.generate();
    expect(again.created).toHaveLength(0);
    expect(service.list('pending')).toHaveLength(0);
  });

  it('reject 已处理的提案 → 409', async () => {
    writeBacklog([openBacklogEntry('b1', 'open')]);
    const [proposal] = service.generate().created;
    await service.approve(proposal.id);
    expect(() => service.reject(proposal.id)).toThrowError(/已处理/);
  });

  it('approve → 触发 runner（会话标题 = 提案标题）并置 approved', async () => {
    writeBacklog([openBacklogEntry('b1', 'open')]);
    const [proposal] = service.generate().created;
    const result = await service.approve(proposal.id);
    expect(result.sessionId).toBe('session-1');
    expect(result.proposal.status).toBe('approved');
    expect(runnerCalls).toHaveLength(1);
    expect(runnerCalls[0]).toMatchObject({ source: 'proposal', title: proposal.title });
    expect(runnerCalls[0].prompt).toContain(proposal.title);
    expect(runnerCalls[0].prompt).toContain('backlog-open');
  });

  it('approve 非 pending → 409，且不触发 runner', async () => {
    writeBacklog([openBacklogEntry('b1', 'open')]);
    const [proposal] = service.generate().created;
    service.reject(proposal.id);
    await expect(service.approve(proposal.id)).rejects.toMatchObject({ status: 409 });
    expect(runnerCalls).toHaveLength(0);
  });

  it('approve 但 runner 未启动 → 回滚 pending + 500', async () => {
    writeBacklog([openBacklogEntry('b1', 'open')]);
    const [proposal] = service.generate().created;
    failNextStart = '创建会话失败：db closed';
    await expect(service.approve(proposal.id)).rejects.toMatchObject({ status: 500 });
    expect(service.list('pending')).toHaveLength(1);
    expect(service.list('approved')).toHaveLength(0);
  });

  it('approve 但 runner.start 抛错 → 500 且状态回 pending（不得卡死在 approved）', async () => {
    writeBacklog([openBacklogEntry('b1', 'open')]);
    const [proposal] = service.generate().created;
    throwNextStart = 'runner exploded';
    await expect(service.approve(proposal.id)).rejects.toMatchObject({ status: 500 });
    expect(service.list('pending')).toHaveLength(1);
    expect(service.list('approved')).toHaveLength(0);
    // 回滚后可以再次 approve（状态机没有卡死）
    const again = await service.approve(proposal.id);
    expect(again.proposal.status).toBe('approved');
  });

  it('不存在的 id → 404', async () => {
    await expect(service.approve('nope')).rejects.toMatchObject({ status: 404 });
    expect(() => service.reject('nope')).toThrowError(/不存在/);
  });
});
