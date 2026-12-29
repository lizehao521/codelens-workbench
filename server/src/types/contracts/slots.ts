/**
 * 跨端契约单一来源（批次 2.2）：模型编排（思考档位 / 槽位 / 用量 / 降级）共享类型。
 *
 * 客户端 `client/src/types/orchestration.ts` 以门面形式 re-export 本文件类型，
 * 并只保留浏览器运行时常量（THINKING_LEVELS / DEFAULT_THINKING_LEVEL / normalizeThinkingLevel）。
 * 服务端 `types/agent-events.ts` / `types/run-state.ts` 复用这些类型，不得再各写一份。
 *
 * 本文件必须保持纯类型/纯常量（不得 import node:* 或服务端运行时模块）。
 */
import type { ThinkingLevel } from './session.js';

/** 单个槽位的配置（修饰槽 refine / 思考槽 reasoner）。 */
export interface SlotConfig {
  provider: string;
  model: string;
  /** v1.1：跨 Provider 时自带的 Base URL（缺省 = 沿用执行模型同 Provider 解析）。 */
  baseUrl?: string;
  /** v1.1：跨 Provider 时自带的密钥（仅存本浏览器，随请求发送）。 */
  apiKey?: string;
}

/** 槽位降级原因（服务端 SseSlotDegradedPayload['reason'] 与客户端共用同一集合）。 */
export const SLOT_DEGRADE_REASONS = [
  'timeout',
  'upstream_error',
  'invalid_json',
  'schema_invalid',
  'empty',
  'circuit_open',
  'missing_slot_key',
  'slot_unavailable_in_trial',
] as const;
export type SlotDegradeReason = (typeof SLOT_DEGRADE_REASONS)[number];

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
 * 运行报告中的降级事实（服务端 `RunDegradedSlotRecord` 已改为该类型的别名）。
 * 服务端只持久化 slot/reason，detail/at 可能缺省——
 * 前端展示时优先用 SSE 帧的 detail，再回落到这里。
 * reason 保持 `string` 而非 `SlotDegradeReason`：兼容历史落盘/旧版服务端数据。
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

/** 思考档位在契约里也属于共享枚举（re-export 便于客户端单入口引用）。 */
export type { ThinkingLevel };
