/**
 * 模型编排相关的共享类型（思考深度档位 / 槽位 / 成本 / 降级事件）。
 *
 * 为什么单独成文件：
 *  - `types/index.ts` 已达行数棘轮上限（ceiling 800，物理行零余量），新类型再堆进去
 *    会直接触发 `check:file-size` 门禁。
 *  - 这里用「声明合并（module augmentation）」把新字段挂到 index 的既有接口上；
 *    tsc 编译期会扫描全部 src 文件，augmentation 自动全局生效，index.ts 无需任何改动。
 */

/** 思考深度档位：0=无 / 1=少 / 2=中 / 3=多。与后端 sessions.thinking_level 同集合。 */
export type ThinkingLevel = 0 | 1 | 2 | 3;

/** 四档的对外文案与说明（供选择器渲染，数组顺序即展示顺序）。 */
export const THINKING_LEVELS: ReadonlyArray<{
  level: ThinkingLevel;
  label: string;
  short: string;
  desc: string;
  isDefault: boolean;
}> = [
  { level: 0, label: '无', short: '直出', desc: '不显式思考，直接作答。', isDefault: false },
  { level: 1, label: '少', short: '轻推理', desc: '默认档，轻度推理，兼顾速度与质量。', isDefault: true },
  { level: 2, label: '中', short: '深度规划', desc: '更充分的规划与推理，耗时略增。', isDefault: false },
  { level: 3, label: '多', short: '极致推理', desc: '最充分的推理，消耗更多 token。', isDefault: false },
];

/** 默认档位：与后端 env `THINKING_LEVEL` 默认值保持一致。 */
export const DEFAULT_THINKING_LEVEL: ThinkingLevel = 1;

/**
 * 类型守卫：把任意来源（后端回显 / 旧缓存）收敛为合法档位。
 * 非法值（undefined / 越界 / 非整数）一律回退默认档，绝不阻断会话恢复。
 */
export function normalizeThinkingLevel(raw: unknown): ThinkingLevel {
  return raw === 0 || raw === 1 || raw === 2 || raw === 3 ? raw : DEFAULT_THINKING_LEVEL;
}

/**
 * 声明合并：给既有请求/会话类型补字段。
 * 这样 `ServerSession.thinkingLevel`、`AgentStreamRequest.thinkingLevel`
 * 在全局可用，而 types/index.ts 保持零改动（守行数棘轮）。
 */
declare module './index' {
  interface ServerSession {
    /** 会话级思考深度档位（后端 sessions.thinking_level 回显） */
    thinkingLevel?: ThinkingLevel;
    /** 片4：归档分组维度（默认「默认」组）。 */
    project?: string;
    /** 片4：规则式自动摘要（{ at, text } 或字符串；null = 未生成）。 */
    summary?: { at: number; text: string } | string | null;
  }
  interface AgentStreamRequest {
    /** 思考深度档位；发送前选定，缺省时后端 resolve 后同为 1 */
    thinkingLevel?: ThinkingLevel;
    /** 修饰槽声明的 Provider（与 refineModel 成对；缺一不发送） */
    refineProvider?: string;
    /** 修饰槽声明的模型 */
    refineModel?: string;
    /** 思考槽声明的 Provider（与 reasonerModel 成对；仅“指定模型”时发送） */
    reasonerProvider?: string;
    /** 思考槽声明的模型 */
    reasonerModel?: string;
    /** 思考槽扩展（v1.1）：跨 Provider 时自带的 Base URL（与执行模型解耦） */
    reasonerBaseUrl?: string;
    /** 思考槽扩展（v1.1）：跨 Provider 时自带的密钥（仅存本浏览器，随请求发送） */
    reasonerApiKey?: string;
  }
  interface RunReport {
    /** 分槽用量（R-2：仅实际调用过槽位时才出现；示意估算，非账单） */
    slotCost?: {
      refine?: SlotUsageSummary;
      reasoner?: ReasonerUsageSummary;
      /** 执行主模型用量（与顶层 prompt/completion 同源，槽位分列用）。 */
      execute?: { promptTokens: number; completionTokens: number };
    };
    /** 本 run 发生过的槽位降级（旧数据/未启用时缺省） */
    degradedSlots?: RunDegradedSlot[];
  }
}

// ── A/C 刀共用的槽位类型（与 server/src/types/agent-events.ts 对齐） ──

/** 单个槽位的配置。A 刀只用到修饰槽（Refine），C 刀复用为思考槽。 */
export interface SlotConfig {
  provider: string;
  model: string;
  /** v1.1：跨 Provider 时自带的 Base URL（缺省 = 沿用执行模型同 Provider 解析）。 */
  baseUrl?: string;
  /** v1.1：跨 Provider 时自带的密钥（明文存 localStorage，随请求发送；仅本浏览器）。 */
  apiKey?: string;
}

/** 槽位降级原因：与服务端 `SseSlotDegradedPayload['reason']` 同集合。 */
export type SlotDegradeReason =
  | 'timeout'
  | 'upstream_error'
  | 'invalid_json'
  | 'schema_invalid'
  | 'empty'
  | 'circuit_open'
  | 'missing_slot_key'
  | 'slot_unavailable_in_trial';

/** 槽位降级事件（每发生一次发一帧；缺失的槽位不发）。 */
export interface SlotDegradedPayload {
  runId: string;
  slot: 'refine' | 'reasoner';
  reason: SlotDegradeReason;
  stage: 'refine' | 'plan' | 'reflect';
  detail: string;
  at: number;
}

/**
 * 运行报告中的降级事实。
 * 服务端只持久化 slot/reason（run-state.ts），detail/at 可能缺省——
 * 前端展示时优先用 SSE 帧的 detail，再回落到这里。
 */
export interface RunDegradedSlot {
  slot: 'refine' | 'reasoner';
  reason: string;
  detail?: string;
  at?: number;
}

/** 分槽用量摘要（成本预览用；示意估算，非账单）。 */
export interface SlotUsageSummary {
  promptTokens: number;
  completionTokens: number;
  calls: number;
  durationMs: number;
}
/** 思考槽用量额外带降级标记（熔断短路时 calls=0 但 degraded=true）。 */
export interface ReasonerUsageSummary extends SlotUsageSummary {
  degraded: boolean;
}

/**
 * 思考槽的三种取值：
 *  - `null` = 关闭；
 *  - `'follow'` = 跟随执行模型（后端与「关闭」等价，都不产生独立调用）；
 *  - `{provider,model}` = 指定独立思考模型。
 */
export type ReasonerSetting = SlotConfig | 'follow' | null;