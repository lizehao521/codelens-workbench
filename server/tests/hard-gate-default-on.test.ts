/** 判据（A′ · v2.78.1）：硬闸默认值真正的落点是 `env-agent-slice.ts` 的三项 schema 默认值。
 *
 * 背景（2026-12-24 评审 P0 + 蓝军第二认定）：`createBudget()` 的 `...overrides` 在末位展开，
 * 而唯一生产调用点 `agent-loop.service.ts::prepareSession` 显式透传 `config.agentHard*`，
 * 于是 `loop-budget.ts` 里的函数内默认值永远被覆盖 —— 只在 `loop-budget.ts` 改默认值
 * 会得到「自称有兜底、实际仍关闭」的虚假安全感。本判据锁三件事：
 *   ① 默认配置真的产出 200 轮 / 30 分钟（来源唯一 = env schema 默认值）；
 *   ② 这些值真的进 `createBudget()`（同款入参 + 静态断言唯一生产调用点透传三字段）；
 *   ③ 默认闸到点真的停，且没到点不停；显式放大仍然可用（不是把上限写死成 200）。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { envSchema } from '../src/config/env.js';
import { mapAgentSliceConfig } from '../src/config/env-agent-slice.js';
import { checkTermination, createBudget } from '../src/services/agent/loop-budget.js';

/** 生产同款：config → createBudget 三字段（见 agent-loop.service.ts prepareSession）。 */
function productionBudget(env: Record<string, string> = {}) {
  const config = mapAgentSliceConfig(envSchema.parse(env));
  return createBudget({
    maxToolCalls: config.agentMaxToolCalls,
    totalBudgetMs: config.agentTaskBudgetMs,
    maxIterations: config.agentHardMaxIterations,
    hardWallClockMs: config.agentHardWallClockMs,
    hardTokenBudget: config.agentHardTokenBudget,
  });
}

describe('A′ 硬闸默认值落点（env schema，而非 createBudget 函数内默认值）', () => {
  it('默认配置 → 200 轮 / 1_800_000ms / token 闸 0（关）', () => {
    const config = mapAgentSliceConfig(envSchema.parse({}));
    expect([config.agentHardMaxIterations, config.agentHardWallClockMs, config.agentHardTokenBudget])
      .toEqual([200, 1_800_000, 0]);
  });

  it('默认值真的进 createBudget（否则默认开是空话）', () => {
    const budget = productionBudget();
    expect([budget.maxIterations, budget.hardWallClockMs, budget.hardTokenBudget]).toEqual([200, 1_800_000, 0]);
  });

  it('静态：唯一生产调用点仍显式透传三字段（改配置名即红）', () => {
    const src = readFileSync(path.join(process.cwd(), 'src/services/agent/agent-loop.service.ts'), 'utf8');
    const call = src.slice(src.indexOf('createBudget({'));
    for (const field of ['maxIterations: config.agentHardMaxIterations', 'hardWallClockMs: config.agentHardWallClockMs', 'hardTokenBudget: config.agentHardTokenBudget']) {
      expect(call).toContain(field);
    }
  });

  it('触发：默认第 200 轮即停，finishReason=max_iterations', () => {
    const budget = productionBudget();
    budget.iteration = 199;
    expect(checkTermination(budget)).toEqual({ kind: 'continue' });
    budget.iteration = 200;
    const hit = checkTermination(budget);
    expect(hit.kind).toBe('stop');
    expect(hit).toMatchObject({ finishReason: 'max_iterations' });
    if (hit.kind === 'stop') expect(hit.detail).toContain('绝对迭代硬上限 200');
  });

  it('触发：默认墙钟 30 分钟到点即停，finishReason=budget_exhausted', () => {
    const budget = productionBudget();
    const now = budget.startedAt + 1_800_000 - 1;
    expect(checkTermination(budget, 0, 0, now)).toEqual({ kind: 'continue' });
    const hit = checkTermination(budget, 0, 0, budget.startedAt + 1_800_000);
    expect(hit.kind).toBe('stop');
    expect(hit).toMatchObject({ finishReason: 'budget_exhausted' });
    if (hit.kind === 'stop') expect(hit.detail).toContain('1800s');
  });

  it('显式放宽仍然可用：10000 轮不被默认 200 封顶；显式 0 = 关闸', () => {
    const wide = productionBudget({ AGENT_HARD_MAX_ITERATIONS: '10000', AGENT_HARD_WALL_CLOCK_MS: '0' });
    expect([wide.maxIterations, wide.hardWallClockMs]).toEqual([10000, 0]);
    wide.iteration = 5000;
    expect(checkTermination(wide)).toEqual({ kind: 'continue' });
    const off = productionBudget({ AGENT_HARD_MAX_ITERATIONS: '0' });
    off.iteration = 99_999;
    expect(checkTermination(off)).toEqual({ kind: 'continue' });
  });
});
