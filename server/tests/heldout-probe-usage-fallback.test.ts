/**
 * 轮 46 · R46-C1 判据：heldout 探针执行器 —— usage 缺失的 fallback 必须**严格越线**。
 *
 * 被钉住的语义（heldout-service.ts:119）：
 *   `budget.efficiency = tokensUsed <= (maxTokens ?? ∞) ? 1 : 0`
 * 也就是说「等于上限」仍算**通过**。旧写法把缺失 usage 折成 `task.maxTokens`，正好落在
 * 通过边界上 → 缺 usage 的探针永远满效率分（注释自述的「预算闸不得因缺 usage 永不触发」
 * 恰好相反）。`budget.efficiency` 又是 `probe-budget` 探针的 criticalCriteria → 细判在
 * 这条判据上等于关闭（假绿）。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/heldout-probe-usage-fallback.test.ts
 */
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import {
  HeldoutRepository, HeldoutService, scoreProbeExecutions,
  type ProbeTask,
} from '../src/services/governance/heldout-service.js';
import { createPinnedProbeExecutor } from '../src/services/governance/heldout-executor.js';

function memDb() {
  const raw = new DatabaseSync(':memory:');
  return {
    exec: (sql: string) => raw.exec(sql),
    run: (sql: string, params?: unknown) => raw.prepare(sql).run(...((params as never[]) ?? [])),
    get: (sql: string, params?: unknown) => raw.prepare(sql).get(...((params as never[]) ?? [])),
    all: (sql: string, params?: unknown) => raw.prepare(sql).all(...((params as never[]) ?? [])),
  };
}

const POLICY = { version: 1, lessons: ['L'], thresholds: {}, lessonStatus: {} } as never;

/** 探针任务：budget.efficiency 是它的 critical 判据（与生产 probe-budget 同形）。 */
const TASK: ProbeTask = {
  id: 'probe-budget', taskKind: 'chat', message: '1+1 等于几？',
  criticalCriteria: ['budget.efficiency'], maxTokens: 64,
};

type ChatResult = { content?: string; toolCalls?: unknown[]; usage?: { promptTokens?: number; completionTokens?: number } };

function executorWith(chat: () => Promise<ChatResult> | ChatResult) {
  return createPinnedProbeExecutor({ getVersion: () => POLICY, chat, assess: () => 0.7 });
}

describe('R46-C1 · heldout 探针 usage 缺失 fallback 不得落在通过边界', () => {
  it('usage 缺失 → tokensUsed 严格超过 maxTokens → budget.efficiency = 0（旧写法 = maxTokens → 白拿 1）', async () => {
    const e = await executorWith(() => ({ content: '答案：2', toolCalls: [] })).run(TASK, 1);
    expect(e.maxTokens).toBe(64);
    expect(e.tokensUsed).toBe(65); // maxTokens + 1：缺失 usage 只能按「超支」算（fail-closed）
    expect(e.tokensUsed).toBeGreaterThan(e.maxTokens!);
    expect(scoreProbeExecutions([e], [e]).base['budget.efficiency']).toBe(0);
  });

  it('usage 存在 → 精确取 prompt+completion；预算内 1 / 超预算 0；非有限 usage 走缺失分支', async () => {
    const within = await executorWith(() => ({
      content: 'ok', toolCalls: [], usage: { promptTokens: 10, completionTokens: 5 },
    })).run(TASK, 1);
    expect(within.tokensUsed).toBe(15);
    expect(scoreProbeExecutions([within], [within]).base['budget.efficiency']).toBe(1);

    const over = await executorWith(() => ({
      content: 'ok', toolCalls: [], usage: { promptTokens: 100, completionTokens: 5 },
    })).run(TASK, 1);
    expect(over.tokensUsed).toBe(105);
    expect(scoreProbeExecutions([over], [over]).base['budget.efficiency']).toBe(0);

    // JSON 可以把 usage 写成 1e999（→ Infinity）或 NaN；非有限数不得冒充「有账单」。
    const bogus = await executorWith(() => ({
      content: 'ok', toolCalls: [], usage: { promptTokens: Number.POSITIVE_INFINITY, completionTokens: 0 },
    })).run(TASK, 1);
    expect(bogus.tokensUsed).toBe(65);
    expect(Number.isFinite(bogus.tokensUsed)).toBe(true);
  });

  it('e2e：base 有 usage（预算内）/ candidate 缺 usage → 细判 reject（CRITICAL_REGRESSION:budget.efficiency）', async () => {
    const repo = new HeldoutRepository(memDb() as never);
    const service = new HeldoutService({
      repo,
      tasks: [TASK],
      budgetTokens: 2000,
      executor: {
        async run(task, version) {
          const pinned = createPinnedProbeExecutor({
            getVersion: () => ({ version, lessons: [], thresholds: {}, lessonStatus: {} } as never),
            chat: async () => (version === 1
              ? { content: '答案：2', toolCalls: [], usage: { promptTokens: 10, completionTokens: 5 } }
              : { content: '答案：2', toolCalls: [] }), // 候选版本不报 usage
            assess: () => 0.7,
          });
          return pinned.run(task, version);
        },
      },
    });
    const record = await service.evaluate({ judgeRunId: 1, candidateVersion: 2, baseVersion: 1 });
    expect(record.verdict).toBe('reject');
    expect(record.reason).toContain('CRITICAL_REGRESSION:budget.efficiency');
    expect(record.scores?.base['budget.efficiency']).toBe(1);
    expect(record.scores?.candidate['budget.efficiency']).toBe(0);
  });

  it('静态防回退：源码不得再写「缺失 → maxTokens」的边界 fallback，必须是 maxTokens + 1', () => {
    const src = readFileSync(new URL('../src/services/governance/heldout-executor.ts', import.meta.url), 'utf8');
    expect(src).toContain('task.maxTokens + 1');
    expect(src).not.toContain('|| task.maxTokens');
  });
});
