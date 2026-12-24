/** 判据（C1·Judge）：三道绝对硬闸的缺省=关闭、显式值可映射、非法值不得伪装合法。 */
import { describe, expect, it } from 'vitest';
import { envSchema } from './env.js';
import { mapAgentSliceConfig } from './env-agent-slice.js';

const hard = (input: Record<string, string>) => {
  const config = mapAgentSliceConfig(envSchema.parse(input));
  return [config.agentHardMaxIterations, config.agentHardWallClockMs, config.agentHardTokenBudget];
};

describe('绝对硬闸配置', () => {
  it('不配置时维持历史上不硬停的语义', () => {
    expect(hard({})).toEqual([0, 0, 0]);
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
