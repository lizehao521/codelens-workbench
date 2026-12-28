/**
 * 轮 113 · R113-C1 判据：`promoteAgentActionable` 的读-改-写必须走
 * **同一把跨进程锁**（`withBacklogLock`），不得裸奔 RMW。
 *
 * 诊断（轮 113 双循环互审 · 裸奔清单 B1）：
 *   `defect-registrar.ts` 的 `writeToBacklog` 已用 `withBacklogLock` 串行化
 *   「读 → 改 → 写」（FIX(H)：并发收尾相互覆盖丢记录），但同一个文件里的
 *   `promoteAgentActionable` 仍是 `readBacklogFrom` → 改内存 → `writeBacklogAtomic`
 *   **整段在锁外**。两个 run 收尾同时发生时：A 走 writeToBacklog 追加新缺陷登记，
 *   B 走 promote 用锁外读到的旧快照整体覆写 → A 刚登记的缺陷被静默丢弃（账本丢条）。
 *
 * 判据（可测、可红）：
 *   ① promote 的写路径确实持有那把锁 —— 陈旧 `.lock`（mtime > 5s）会被回收，
 *      锁内创建的锁文件在调用结束后清除 → 该方法留下的客观痕迹；
 *   ④ 对照组：已知持锁的 `writeToBacklog` 同断言成立（证明 ① 的观测不是恒真）；
 *   ⑤ 反向探针：无锁 RMW 实现（旧代码形态）下 ① 的断言必红。
 *   ②③ 行为不变：提升计数 / 状态迁移 / 无 actionable 时不写盘（逐字节不变）。
 *
 * 运行方式：npx vitest run src/services/rsi/backlog-promote-lock.test.ts（cwd=server）
 * 预期结果：全绿；把 promote 改回锁外 RMW → ①②⑤ 相关断言立刻红。
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promoteAgentActionable, writeToBacklog, scanRunForDefects } from './defect-registrar.js';
import type { RunStateData } from '../../types/run-state.js';

let dir = '';
let backlogPath = '';
let lockPath = '';

const defect = (actionable: boolean, key: string) => ({
  id: `d-${key}`,
  source: 'error' as const,
  severity: 'high' as const,
  symptom: 's',
  location: 'run',
  evidence: 'e',
  agentActionable: actionable,
  at: 1,
  dedupKey: `k-${key}`,
});

const seed = (actionable: boolean): void => {
  writeFileSync(
    backlogPath,
    `${JSON.stringify({ entries: [{ id: 'e1', status: 'candidate', defects: [defect(actionable, 'a')], createdAt: 1, updatedAt: 1 }] }, null, 2)}\n`,
    'utf8',
  );
};

/** 陈旧锁（mtime 退到 10s 前）：持锁实现会回收它，无锁实现原样留着。 */
const seedStaleLock = (): void => {
  writeFileSync(lockPath, '', 'utf8');
  const past = new Date(Date.now() - 10_000);
  utimesSync(lockPath, past, past);
};

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'codelens-promote-lock-'));
  backlogPath = path.join(dir, 'backlog.json');
  lockPath = `${backlogPath}.lock`;
});

afterEach(() => {
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
});

describe('R113-C1 · promoteAgentActionable 必须与 writeToBacklog 共用同一把锁', () => {
  it('① promote 释放锁（陈旧 .lock 被回收，锁文件在调用后清除）', () => {
    seed(true);
    seedStaleLock();
    expect(promoteAgentActionable(backlogPath)).toBe(1);
    expect(existsSync(lockPath), 'promote 未持有/未回收锁 → 写路径仍在锁外裸奔').toBe(false);
  });

  it('② 行为不变：candidate + agentActionable → agent_actionable，计数 1', () => {
    seed(true);
    expect(promoteAgentActionable(backlogPath)).toBe(1);
    const after = JSON.parse(readFileSync(backlogPath, 'utf8')) as { entries: Array<{ status: string }> };
    expect(after.entries[0]!.status).toBe('agent_actionable');
  });

  it('③ 行为不变：无 actionable 缺陷 → 返回 0 且不写盘（逐字节不变）', () => {
    seed(false);
    const before = readFileSync(backlogPath, 'utf8');
    expect(promoteAgentActionable(backlogPath)).toBe(0);
    expect(readFileSync(backlogPath, 'utf8')).toBe(before);
  });

  it('④ 对照组：writeToBacklog（已知持锁）同样回收陈旧锁 —— 观测手段不是恒真', () => {
    const state = {
      runId: 'r', sessionId: 's', provider: 'p', model: 'm', channel: 'react',
      startedAt: 1, endedAt: null, status: 'running', finishReason: null,
      stages: [], tools: [], approvals: [], fileChanges: [],
      errors: [{ code: 'X', kind: 'error', message: 'boom', at: 1 }],
      degradedSlots: [], budget: null, budgetAdjustments: [], cutoff: null,
      cost: {
        promptTokens: 0, completionTokens: 0, reviewPromptTokens: 0, reviewCompletionTokens: 0, durationMs: 0,
        refinePromptTokens: 0, refineCompletionTokens: 0, refineCalls: 0, refineDurationMs: 0,
        reasonerPromptTokens: 0, reasonerCompletionTokens: 0, reasonerCalls: 0, reasonerDurationMs: 0,
        reasonerDegraded: false,
      },
    } as unknown as RunStateData;
    const { defects } = scanRunForDefects(state);
    seedStaleLock();
    expect(writeToBacklog(defects, backlogPath).length).toBe(1);
    expect(existsSync(lockPath)).toBe(false);
  });

  it('⑤ 反向探针：无锁 RMW 实现（旧代码形态）→ ① 的断言必红', () => {
    seed(true);
    seedStaleLock();
    // 旧实现形态：锁外读 → 改内存 → 原子写（不碰锁）
    const raw = JSON.parse(readFileSync(backlogPath, 'utf8')) as {
      entries: Array<{ status: string; defects: Array<{ agentActionable: boolean }> }>;
    };
    for (const e of raw.entries) {
      if (e.status !== 'candidate') continue;
      if (e.defects.some((d) => d.agentActionable)) e.status = 'agent_actionable';
    }
    writeFileSync(backlogPath, `${JSON.stringify(raw, null, 2)}\n`, 'utf8');
    expect(existsSync(lockPath), '无锁 RMW 下陈旧锁原样留存 → ① 的断言确实能打红').toBe(true);
  });
});
