/**
 * 主动型 run 的「用哪个模型跑」解析器。
 *
 * 为什么需要它：例行任务 / 工作提案是服务端自发触发的，没有请求体里的 provider+model；
 * 但 AgentRunRequest 两个字段都必填（resolveBaseUrl 对未知 provider 直接抛），
 * 所以必须有一条确定性的解析链，而不是把某个硬编码模型写死在调度器里。
 *
 * 解析顺序（先显式、再就近、最后兜底）：
 *   1. env 显式指定：ROUTINE_PROVIDER [+ ROUTINE_MODEL]；
 *   2. 最近一次会话的 provider/model（用户当前在用的那个）——provider 必须是已知 provider；
 *   3. registry 第一个 provider 的 defaultModel（保证「至少跑得起来」，不一定有钥匙）。
 */

import type { Db } from '../../repositories/db.js';
import { getProvider, listProviders } from '../../providers/registry.js';

export interface RunTarget {
  provider: string;
  model: string;
}

export const ROUTINE_PROVIDER_ENV = 'ROUTINE_PROVIDER';
export const ROUTINE_MODEL_ENV = 'ROUTINE_MODEL';

/** 解析本次主动型 run 的目标模型；永不抛（最坏情况回落到 registry 默认）。 */
export function resolveRunTarget(db: Db, env: NodeJS.ProcessEnv = process.env): RunTarget {
  const envProvider = env[ROUTINE_PROVIDER_ENV]?.trim();
  if (envProvider) {
    const info = getProvider(envProvider);
    if (info) {
      const envModel = env[ROUTINE_MODEL_ENV]?.trim();
      return { provider: envProvider, model: envModel || info.defaultModel || info.models[0]?.id || '' };
    }
    console.warn(`[proactive] ${ROUTINE_PROVIDER_ENV}=${envProvider} 不是已知 provider，忽略`);
  }

  const recent = db.get<{ provider: string; model: string }>(
    'SELECT provider, model FROM sessions ORDER BY updated_at DESC LIMIT 1',
  );
  if (recent?.provider && recent?.model && getProvider(recent.provider)) {
    return { provider: recent.provider, model: recent.model };
  }

  const first = listProviders()[0];
  if (first) {
    return { provider: first.id, model: first.defaultModel || first.models[0]?.id || '' };
  }
  // registry 为空（被外部同步清空等极端情形）：给一个语法合法的占位，
  // 让 run 在 prepareSession 里以 MISSING_API_KEY / 上游错误收场，而不是在这里崩。
  return { provider: 'deepseek', model: 'deepseek-v3' };
}
