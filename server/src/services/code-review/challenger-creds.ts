/**
 * 对抗复制体（challenger）凭据解析：异构模型接入点。
 *
 * 为什么需要：主审查员与对抗审查员共用同一模型时盲区相关，对抗收敛信号失真。
 * CODE_REVIEW_CHALLENGER_BASE_URL / _API_KEY / _MODEL 允许把对抗体指到另一个
 * （ cheaper / 更稳定 / 异构 ）上游；按字段回退主凭据，全空 = 行为与旧版一致。
 * 装配层（code-review assembly 与 fullstack runtime）共用本解析，口径唯一。
 */
export interface ChallengerCreds {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly model: string;
}

export function resolveChallengerCreds(env: NodeJS.ProcessEnv, primary: ChallengerCreds): ChallengerCreds {
  const baseUrl = (env.CODE_REVIEW_CHALLENGER_BASE_URL ?? '').trim();
  const apiKey = (env.CODE_REVIEW_CHALLENGER_API_KEY ?? '').trim();
  const model = (env.CODE_REVIEW_CHALLENGER_MODEL ?? '').trim();
  if (!baseUrl && !apiKey && !model) return primary;
  return {
    baseUrl: baseUrl || primary.baseUrl,
    apiKey: apiKey || primary.apiKey,
    model: model || primary.model,
  };
}
