/**
 * L2 模块集成（CRR-2026-03 / R1-12）：真实 SQLite + 真实 `SessionRepository`。
 *
 * 覆盖：
 *   1. AC-R16：`/api/sessions/search` 与召回共用同一 `search()`，其返回序/字段/片段窗口保持不变
 *      （本需求不改 `session.repository.ts`，此用例是"没被改坏"的回归锚）。
 *   2. AC-R12 第二层：`_` 仍被 `/[%_\\]/g` + `ESCAPE` 转义，`a_b` 不命中 `axb`。
 *   3. AC-R14：`run_report.recall` 恰 4 字段，且键序在 `downgrades` 之前；无 recall 时键不存在。
 *   4. DFX 4.1-2：3000 条会话下 P95 计时（1 万级仍记 U-09，不以本用例冒充）。
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { SessionRepository } from '../src/services/memory/session.repository.js';
import { buildRunReport } from '../src/services/agent/run-state-report.js';
import { runRecallSlot } from '../src/services/agent/run-recall-slot.js';
import type { RunStateData } from '../src/types/run-state.js';

const DEVICE = 'device-hash-l2';

let dir: string;
let db: Db;
let sessions: SessionRepository;

/** 最小 state：只填 buildRunReport 会读的字段。 */
function stateWith(extra: Partial<RunStateData>): RunStateData {
  return {
    runId: 'r1', sessionId: 'self', provider: 'custom', model: 'm', channel: null,
    startedAt: 1000, endedAt: 2000, status: 'ok', finishReason: 'converged',
    stages: [], tools: [], approvals: [], fileChanges: [], errors: [],
    cost: { promptTokens: 10, completionTokens: 5, reviewPromptTokens: 0, reviewCompletionTokens: 0 },
    budget: null, budgetAdjustments: [], cutoff: null,
    ...extra,
  } as RunStateData;
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'codelens-recall-l2-'));
  db = createDb(path.join(dir, 'l2.db'));
  db.exec(SCHEMA_SQL);
  sessions = new SessionRepository(db);
});

afterEach(() => {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // 清理失败不影响测试结论（环境侧 best-effort）。
  }
});

describe('search 语义回归（AC-R16 / AC-R12）', () => {
  it('a_b 只命中字面量，不命中 axb（下划线仍被转义）', () => {
    const underscore = sessions.create({ provider: 'p', model: 'm', title: '下划线', deviceTokenHash: DEVICE }).id;
    const wildcardish = sessions.create({ provider: 'p', model: 'm', title: '近似', deviceTokenHash: DEVICE }).id;
    sessions.setSummary(underscore, JSON.stringify({ at: 1, text: '约定使用 a_b 命名' }));
    sessions.setSummary(wildcardish, JSON.stringify({ at: 1, text: '这里讨论 axb 方案' }));

    const hits = sessions.search('a_b', DEVICE, 10);
    expect(hits.map((h) => h.sessionId)).toEqual([underscore]);
  });

  it('返回结构稳定：字段集合与顺序固定（快照）', () => {
    const id = sessions.create({ provider: 'p', model: 'm', title: '召回目标', deviceTokenHash: DEVICE }).id;
    sessions.setSummary(id, JSON.stringify({ at: 1, text: 'ZZQKEY 历史结论：走重试' }));

    const hits = sessions.search('ZZQKEY', DEVICE, 10);
    // 对象键序也钉住：字段扩张或重排都必须显式改快照。
    // snippet 是 summary 原文（本仓库摘要以 JSON `{at,text}` 存整段），故此处保留 JSON 串。
    expect(JSON.stringify(hits)).toBe(JSON.stringify([{
      sessionId: id,
      title: '召回目标',
      project: '默认',
      updatedAt: hits[0]!.updatedAt,
      source: 'summary',
      snippet: JSON.stringify({ at: 1, text: 'ZZQKEY 历史结论：走重试' }),
    }]));
  });

  it('设备作用域隔离：他人设备的同名摘要不可见', () => {
    const mine = sessions.create({ provider: 'p', model: 'm', deviceTokenHash: DEVICE }).id;
    const other = sessions.create({ provider: 'p', model: 'm', deviceTokenHash: 'other-device' }).id;
    sessions.setSummary(mine, JSON.stringify({ at: 1, text: 'ZZQKEY 我的' }));
    sessions.setSummary(other, JSON.stringify({ at: 1, text: 'ZZQKEY 别人的' }));

    expect(sessions.search('ZZQKEY', DEVICE, 10).map((h) => h.sessionId)).toEqual([mine]);
  });
});

describe('run_report 形状（AC-R14）', () => {
  const recall = { hits: 1, chars: 12, sessionIds: ['s1'], failed: false };

  it('有 recall：恰 4 字段，且键序在 downgrades 之前', () => {
    const report = buildRunReport(stateWith({
      recall,
      downgrades: [{ atStep: 2, from: 3, to: 2, ratio: 0.95, reason: 'ratio≥阈值' }],
    }), { everyRun: true });
    expect(Object.keys(report.recall!).sort()).toEqual(['chars', 'failed', 'hits', 'sessionIds']);
    const keys = Object.keys(report);
    expect(keys.indexOf('recall')).toBeGreaterThanOrEqual(0);
    expect(keys.indexOf('recall')).toBeLessThan(keys.indexOf('downgrades'));
  });

  it('无 recall：键不存在（不是 null）', () => {
    const report = buildRunReport(stateWith({}), { everyRun: true });
    expect('recall' in report).toBe(false);
    expect(Object.keys(report).sort()).not.toContain('recall');
  });
});

describe('端到端召回（真实仓库 + 关键词模式）', () => {
  it('整句自然语言消息在 keywords 模式下能召回（D-10 正面）', () => {
    const id = sessions.create({ provider: 'p', model: 'm', deviceTokenHash: DEVICE }).id;
    sessions.setSummary(id, JSON.stringify({ at: 1, text: 'ZZQKEY 的处理方式：先回滚再重试' }));

    const r = runRecallSlot({
      enabled: true,
      sessions,
      query: { message: 'ZZQKEY how did we handle this last time', mode: 'keywords', maxKeywords: 6 },
      deviceTokenHash: DEVICE,
      excludeSessionId: 'self',
      maxHits: 3,
      maxChars: 600,
    });
    expect(r.failed).toBe(false);
    expect(r.keywordCount).toBe(1);
    expect(r.hits).toBeGreaterThanOrEqual(1);
    expect(r.sessionIds).toContain(id);
  });

  it('中文长句（无标点）在 keywords 模式下能召回（U-05）', () => {
    const id = sessions.create({ provider: 'p', model: 'm', deviceTokenHash: DEVICE }).id;
    sessions.setSummary(id, JSON.stringify({ at: 1, text: '上次处理数据库连接池泄漏：先回滚事务，再重试任务，最后补连接池监控。' }));

    const r = runRecallSlot({
      enabled: true,
      sessions,
      query: { message: '上次我们处理数据库连接池泄漏的问题是怎么解决的', mode: 'keywords', maxKeywords: 6 },
      deviceTokenHash: DEVICE,
      excludeSessionId: 'self',
      maxHits: 3,
      maxChars: 600,
    });
    expect(r.failed).toBe(false);
    expect(r.keywordCount).toBeGreaterThan(1);
    expect(r.hits).toBeGreaterThanOrEqual(1);
    expect(r.sessionIds).toContain(id);
  });

  it('计时：3000 条会话 + K=6 的 P95 ≤ 300ms（1 万级仍记 U-09）', () => {
    // 本仓库 db.transaction 直接执行回调（不是 better-sqlite3 的“返回事务函数”），故无二次调用。
    db.transaction(() => {
      for (let i = 0; i < 3000; i += 1) {
        const sid = sessions.create({ provider: 'p', model: 'm', deviceTokenHash: DEVICE }).id;
        sessions.setSummary(sid, JSON.stringify({ at: i, text: `历史结论 ${i} 关于 keyword${i % 50}` }));
      }
    });

    const samples: number[] = [];
    for (let i = 0; i < 20; i += 1) {
      const t0 = performance.now();
      runRecallSlot({
        enabled: true,
        sessions,
        query: { message: 'keyword1 keyword7 keyword13 keyword21 keyword33 keyword44', mode: 'keywords', maxKeywords: 6 },
        deviceTokenHash: DEVICE,
        excludeSessionId: 'self',
        maxHits: 3,
        maxChars: 600,
      });
      samples.push(performance.now() - t0);
    }
    samples.sort((a, b) => a - b);
    const p95 = samples[Math.ceil(samples.length * 0.95) - 1]!;
    expect(p95).toBeLessThanOrEqual(300);
  });
});