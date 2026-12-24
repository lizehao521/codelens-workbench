/** 判据（C1·Judge）：三道绝对硬闸的缺省值、显式值可映射、非法值不得伪装合法。
 *
 * 2026-12-25（A′，v2.78.1）：迭代 / 墙钟两道闸由「缺省 0 = 关闭」改为「缺省开」
 * （200 轮 / 30 分钟）。原断言 `[0, 0, 0]` 断言的是**旧契约**，改默认值后必然红；
 * 这里不是放宽断言，而是把判据改成断言新契约，并且**额外**保留「显式 0 = 主动关闭」
 * 一条，保证运维仍能放开。
 */
import { describe, expect, it } from 'vitest';
import { envSchema } from './env.js';
import { mapAgentSliceConfig } from './env-agent-slice.js';

const hard = (input: Record<string, string>) => {
  const config = mapAgentSliceConfig(envSchema.parse(input));
  return [config.agentHardMaxIterations, config.agentHardWallClockMs, config.agentHardTokenBudget];
};

describe('绝对硬闸配置', () => {
  it('不配置时按新契约默认开：迭代 200 轮 / 墙钟 30 分钟；token 闸仍默认关', () => {
    expect(hard({})).toEqual([200, 1_800_000, 0]);
  });
  it('显式 0 仍表示关闭该道闸（运维可放开）', () => {
    expect(hard({ AGENT_HARD_MAX_ITERATIONS: '0', AGENT_HARD_WALL_CLOCK_MS: '0' })).toEqual([0, 0, 0]);
  });
  it('显式值能完整映射到运行配置', () => {
    expect(hard({ AGENT_HARD_MAX_ITERATIONS: '12', AGENT_HARD_WALL_CLOCK_MS: '900000', AGENT_HARD_TOKEN_BUDGET: '40000' }))
      .toEqual([12, 900000, 40000]);
  });
  it('布尔值/负数/超大值不能伪装合法硬闸', () => {
    expect(envSchema.safeParse({ AGENT_HARD_MAX_ITERATIONS: '-1' }).success).toBe(false);
    expect(envSchema.safeParse({ AGENT_HARD_WALL_CLOCK_MS: '86400001' }).success).toBe(false);
    expect(envSchema.safeParse({ AGENT_HARD_TOKEN_BUDGET: 'true' }).success).toBe(false);
  });
});
