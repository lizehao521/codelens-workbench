/**
 * RSI 基础请求参数
 */

import { getNextKey } from '../../lib/api-key-pool.js';

/** 基础请求参数 */
const baseArgs = {
  provider: 'custom',
  model: process.env.RSI_MODEL ?? '平衡',
  customBaseUrl: process.env.RSI_BASE_URL ?? process.env.TRIAL_BASE_URL ?? '',
  apiKey: '',
  channelMode: 'native' as const,
  maxIterations: 20,
  temperature: 0.2,
  maxTokens: 8192,
};

/** 获取带有动态 apiKey 的基础参数 */
export function getBaseArgs() {
  return {
    ...baseArgs,
    apiKey: getNextKey(),
  };
}