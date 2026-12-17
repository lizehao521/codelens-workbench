/**
 * 槽位解析：把请求字段翻译成可执行/可降级的槽位（不发起任何网络调用）。
 *
 * 为什么这里同时放配置常量：`server/src/config/env.ts` 已顶到行数棘轮 ceiling（465/465），
 * 再往里加配置项会直接判红，而 AGENTS.md §4 禁止抬高 ceiling。因此槽位相关常量
 * 内聚在本模块（仍支持环境变量覆盖），env.ts 保持零改动，回滚面也更小。
 *
 * 本模块的裁决（见 design §3.5）：
 *  - 未配置 refine* → disabled，不产生任何调用；
 *  - 兜底 Key / 试用模式（isFallback）→ degraded(slot_unavailable_in_trial)；
 *  - 跨 Provider 槽位没有独立密钥 → degraded(missing_slot_key)（A-1：v1 只支持同 Provider）；
 *  - provider/model 不成对 → disabled（schema 层已 400 拦截，这里只做防御）。
 */

export interface SlotSettings {
  /** Refine 单次上限（示意 · 待复核）。 */
  refineTimeoutMs: number;
  /** Reasoner 单次上限（示意 · 待复核，C 刀使用）。 */
  reasonerTimeoutMs: number;
  /** 连续失败打开熔断的阈值（示意 · 待复核，C 刀使用）。 */
  circuitThreshold: number;
  /** 熔断冷却期（示意 · 待复核，C 刀使用）。 */
  circuitCooldownMs: number;
  /** 兜底 Key 是否禁用可选槽位（默认开）。 */
  trialDisabled: boolean;
  /** 是否允许收敛前反思（A-3：首发关闭，C 刀使用）。 */
  reasonerReflect: boolean;
}

function positiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : fallback;
}

function boolFlag(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined || raw.trim() === '') return fallback;
  return raw.trim() === '1' || raw.trim().toLowerCase() === 'true';
}

/** 读取槽位配置；`env` 参数让测试可以不污染进程环境。 */
export function readSlotSettings(env: NodeJS.ProcessEnv = process.env): SlotSettings {
  return {
    refineTimeoutMs: positiveInt(env.REFINE_TIMEOUT_MS, 20_000),
    reasonerTimeoutMs: positiveInt(env.REASONER_TIMEOUT_MS, 25_000),
    circuitThreshold: positiveInt(env.SLOT_CIRCUIT_THRESHOLD, 3),
    circuitCooldownMs: positiveInt(env.SLOT_CIRCUIT_COOLDOWN_MS, 60_000),
    trialDisabled: boolFlag(env.SLOT_TRIAL_DISABLED, true),
    reasonerReflect: boolFlag(env.SLOT_REASONER_REFLECT, false),
  };
}

export interface SlotTarget {
  provider: string;
  model: string;
  baseUrl: string;
  apiKey: string;
}

export type SlotDegradeReason = 'missing_slot_key' | 'slot_unavailable_in_trial';

/**
 * 按模型的思考槽超时覆盖（审计 P2：推理模型首字慢，静态 25s 易误判超时）。
 * 优先级：env `REASONER_TIMEOUT_BY_MODEL`（JSON：模型名→毫秒）> 内置表 > 静态 REASONER_TIMEOUT_MS。
 * **key 口径 = slot.target.model 原值**（不带 provider 前缀；nvidia 系模型名自带前缀，
 * 如 `nvidia/nemotron-3-ultra-550b-a55b`，照原值入表即可）。
 * 熔断逻辑不受影响（阈值/冷却照旧）。
 */
const DEFAULT_MODEL_TIMEOUTS: Record<string, number> = {
  'auto/deepseek-v4.1-flash-1017': 45_000,
  'spark-x2.6': 60_000,
  'nvidia/nemotron-3-ultra-550b-a55b': 90_000,
};

export function resolveReasonerTimeoutMs(
  model: string,
  fallbackMs: number,
  /** NEW40 A-4：miss 可观测——回调由调用方注入（如落 trace），本模块不碰 trace 依赖面。 */
  obs?: { onMiss?: (detail: string) => void },
): number {
  if (!model) {
    obs?.onMiss?.(`model 为空，回落静态 ${fallbackMs}ms`);
    return fallbackMs;
  }
  const envRaw = (process.env.REASONER_TIMEOUT_BY_MODEL ?? '').trim();
  if (envRaw) {
    try {
      const parsed = JSON.parse(envRaw) as Record<string, unknown>;
      const hit = parsed[model];
      if (typeof hit === 'number' && hit > 0) return hit;
    } catch {
      /* env JSON 损坏：回落内置表 */
    }
  }
  const builtin = DEFAULT_MODEL_TIMEOUTS[model];
  if (builtin !== undefined) return builtin;
  // NEW40 A-4：表未命中不再静默——「思考槽又超时了」必须能回查到「表没命中」。
  obs?.onMiss?.(`model=${model} 未命中按模型超时表，回落静态 ${fallbackMs}ms`);
  return fallbackMs;
}

/**
 * 单个槽位的解析结果。
 * `disabled` = 用户没配；`active` = 可调用；`degraded` = 配了但不能调用（必须可见地降级）。
 */
export type ResolvedSlot =
  | { mode: 'disabled' }
  | { mode: 'active'; target: SlotTarget }
  | { mode: 'degraded'; reason: SlotDegradeReason; detail: string };

export interface ResolveSlotInput {
  provider: string;
  /** 修饰槽声明的 provider/model（成对；缺一即视为未配置）。 */
  slotProvider?: string;
  slotModel?: string;
  /**
   * 槽位自带的密钥（v1.1 扩展）：跨 Provider 时思考槽可携带自己的 Key，
   * 与执行模型完全解耦；此时连试用模式限制也不再适用（用的是用户自己的 Key）。
   * 缺省 = 沿用 v1 行为（同 Provider 复用执行密钥）。
   */
  slotApiKey?: string;
  /** 槽位自带的 Base URL（v1.1 扩展）；缺省回落到 baseUrlOf(槽位 provider)。 */
  slotBaseUrl?: string;
  /** 本次请求实际生效的 Key（BYOK 或服务端兜底）。 */
  apiKey: string;
  /** 执行模型的 provider 是否与槽位一致（v1 只允许同 Provider 复用密钥）。 */
  execProvider: string;
  /** 由调用方注入的 baseUrl 解析器（复用 providerBaseUrl，不在此模块碰配置）。 */
  baseUrlOf: (provider: string) => string;
  isFallback: boolean;
  trialDisabled: boolean;
}

export function resolveSlot(input: ResolveSlotInput): ResolvedSlot {
  const { slotProvider, slotModel } = input;
  // 未配置（或不成对，schema 本应已拦截）→ 不产生任何调用。
  if (!slotProvider || !slotModel) return { mode: 'disabled' };

  // 自带密钥（v1.1 扩展）：思考槽携带自己的 Key/Base URL 时，与执行模型完全解耦——
  // 跨 Provider 可用、试用模式限制不适用（用的是用户自己的 Key，不是服务端兜底额度）。
  if (input.slotApiKey) {
    return {
      mode: 'active',
      target: {
        provider: slotProvider,
        model: slotModel,
        baseUrl: input.slotBaseUrl || input.baseUrlOf(slotProvider),
        apiKey: input.slotApiKey,
      },
    };
  }

  // 兜底 Key / 试用模式：多槽位会扩大服务端额度与密钥暴露面，一律禁用但不阻断任务。
  if (input.isFallback && input.trialDisabled) {
    return {
      mode: 'degraded',
      reason: 'slot_unavailable_in_trial',
      detail: '免费试用期间不可用，配置自己的 API Key 后启用',
    };
  }

  // 跨 Provider：请求只携带执行模型的密钥，槽位没有独立密钥，无法安全调用。
  if (slotProvider !== input.execProvider) {
    return {
      mode: 'degraded',
      reason: 'missing_slot_key',
      detail: `槽位 provider 为 ${slotProvider}，但本次请求只携带 ${input.execProvider} 的密钥`,
    };
  }

  return {
    mode: 'active',
    target: {
      provider: slotProvider,
      model: slotModel,
      baseUrl: input.baseUrlOf(slotProvider),
      apiKey: input.apiKey,
    },
  };
}

/** A 刀的便捷入口：解析 Refine 槽。 */
export function resolveRefineSlot(input: Omit<ResolveSlotInput, 'slotProvider' | 'slotModel'> & {
  refineProvider?: string;
  refineModel?: string;
}): ResolvedSlot {
  return resolveSlot({ ...input, slotProvider: input.refineProvider, slotModel: input.refineModel });
}

/**
 * C 刀入口：解析 Reasoner 槽。
 * 「关闭」与「跟随执行模型」都表现为 `reasoner*` 未配置 → disabled，
 * 后端等价正是 design §6 裁决 3 的落地方式。
 */
export function resolveReasonerSlot(input: Omit<ResolveSlotInput, 'slotProvider' | 'slotModel'> & {
  reasonerProvider?: string;
  reasonerModel?: string;
}): ResolvedSlot {
  return resolveSlot({ ...input, slotProvider: input.reasonerProvider, slotModel: input.reasonerModel });
}