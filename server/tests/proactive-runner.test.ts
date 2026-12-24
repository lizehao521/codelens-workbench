/**
 * R10-C3 · ProactiveAgentRunner 的 onSettled 契约：**只调一次、异常吞掉**。
 *
 * 旧实现把钩子直接写在 `.then()` 里：钩子自己抛错会被 `.catch()` 接住再调一次
 * （「成功」被污染成「失败」），第二次仍可能抛成 unhandledRejection —— 注释里
 * 写的「异常被吞掉」在代码里并不存在。本文件把契约钉成红/绿分界。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL, applyMigrations } from '../src/repositories/schema.js';
import { SessionRepository } from '../src/services/memory/session.repository.js';
import { ProactiveAgentRunner } from '../src/services/proactive/proactive-runner.service.js';

type LoopArg = ConstructorParameters<typeof ProactiveAgentRunner>[0]['loop'];

let dir: string;
let db: Db;
let sessions: SessionRepository;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'codelens-runner-'));
  db = createDb(path.join(dir, 'runner.db'));
  db.exec(SCHEMA_SQL);
  applyMigrations(db);
  sessions = new SessionRepository(db);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

function loopOf(run: () => Promise<void> | void): LoopArg {
  return { run } as unknown as LoopArg;
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 25));

describe('ProactiveAgentRunner · onSettled 契约（只调一次、异常吞掉）', () => {
  it('正常收尾：onSettled 恰好 1 次且 started=true', async () => {
    const calls: Array<{ started: boolean }> = [];
    const runner = new ProactiveAgentRunner({ db, sessions, loop: loopOf(async () => {}) });
    const result = await runner.start({
      title: '例行任务', prompt: '跑', source: 'routine',
      onSettled: (r) => calls.push({ started: r.started }),
    });
    expect(result.started).toBe(true);
    await flush();
    expect(calls).toEqual([{ started: true }]);
  });

  it('onSettled 自己抛错：只调 1 次（不得因 .catch 再调一次污染成 started=false）', async () => {
    const calls: Array<{ started: boolean }> = [];
    const runner = new ProactiveAgentRunner({ db, sessions, loop: loopOf(async () => {}) });
    await runner.start({
      title: '例行任务', prompt: '跑', source: 'routine',
      onSettled: (r) => {
        calls.push({ started: r.started });
        throw new Error('hook boom');
      },
    });
    await flush();
    expect(calls).toHaveLength(1);
    expect(calls[0].started).toBe(true);
  });

  it('run 抛错：onSettled 1 次且 started=false（错误传得到调用方）', async () => {
    const calls: Array<{ started: boolean; error?: string }> = [];
    const runner = new ProactiveAgentRunner({
      db, sessions,
      loop: loopOf(async () => { throw new Error('upstream boom'); }),
    });
    await runner.start({
      title: 't', prompt: 'p', source: 'proposal',
      onSettled: (r) => calls.push({ started: r.started, error: r.error }),
    });
    await flush();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ started: false, error: 'upstream boom' });
  });

  it('会话创建失败：started=false，不调 onSettled（也没有后台 run）', async () => {
    const broken = { create: () => { throw new Error('db closed'); } } as unknown as SessionRepository;
    const calls: unknown[] = [];
    const runner = new ProactiveAgentRunner({ db, sessions: broken, loop: loopOf(async () => {}) });
    const result = await runner.start({
      title: 't', prompt: 'p', source: 'routine',
      onSettled: (r) => calls.push(r),
    });
    expect(result).toMatchObject({ started: false, sessionId: '' });
    expect(result.error).toContain('创建会话失败');
    await flush();
    expect(calls).toHaveLength(0);
  });
});
