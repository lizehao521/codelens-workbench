/**
 * 跨端契约单一来源（批次 2.2）：`POST /api/v1/agent/stream` 请求体。
 *
 * 服务端 `validators/agent.schema.ts` 的 `AgentRequestSchema` 与客户端
 * `AgentStreamRequest` 必须字段一一对应；判据 `server/tests/contracts-ssot.test.ts`
 * 断言 `Object.keys(AgentRequestSchema.shape)` 与 AGENT_STREAM_REQUEST_FIELDS 完全一致。
 * 历史上客户端漏了 rsiMeasure / rsiMeasureSamples / writeScope（靠服务端默认兜底），
 * 也曾在 `types/orchestration.ts` 用 `declare module` 打补丁补 7 个字段——两者均已收口。
 *
 * 本文件必须保持纯类型/纯常量（不得 import node:* 或服务端运行时模块）。
 */
import type { ChannelMode, ThinkingLevel } from './session.js';

/** 请求体字段清单（唯一来源；顺序与 AgentRequestSchema 定义顺序一致）。 */
export const AGENT_STREAM_REQUEST_FIELDS = [
  'sessionId',
  'provider',
  'model',
  'apiKey',
  'taskKind',
  'executionMode',
  'customBaseUrl',
  'message',
  'tools',
  'channelMode',
  'rsiMeasure',
  'rsiMeasureSamples',
  'temperature',
  'maxTokens',
  'thinkingLevel',
  'refineProvider',
  'refineModel',
  'reasonerProvider',
  'reasonerModel',
  'reasonerBaseUrl',
  'reasonerApiKey',
  'writeScope',
  'resumeFromCallId',
  'overrideArguments',
] as const;
export type AgentStreamRequestField = (typeof AGENT_STREAM_REQUEST_FIELDS)[number];

/** 任务模式（唯一来源；`services/agent/task-prompts.ts` 从本文件导入并 re-export）。 */
export const TASK_KINDS = ['analyze', 'explain', 'debug', 'optimize', 'verify'] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

/** 写范围锁：允许写的沙箱内相对路径前缀列表。 */
export interface WriteScopeContract {
  allow: string[];
}

/** `POST /api/v1/agent/stream` 请求体（客户端发送类型；服务端经 zod 校验后得到默认值）。 */
export interface AgentStreamRequest {
  sessionId?: string;
  provider: string;
  model: string;
  apiKey?: string;
  /** 五类任务模式（analyze/explain/debug/optimize/verify）；缺省=自动，模型自定 */
  taskKind?: TaskKind;
  /** 执行方式：plan=按计划执行，goal=以目标模式执行此计划；缺省不追加 */
  executionMode?: 'plan' | 'goal';
  /** 自定义 Provider（provider='custom'）的 Base URL，透传给服务端 resolveBaseUrl */
  customBaseUrl?: string;
  message: string;
  tools?: string[];
  channelMode?: ChannelMode;
  /** 是否测量轮；服务端默认 true（false = 不进入 RSI 跨代对账）。 */
  rsiMeasure?: boolean;
  /** 测量采样次数；服务端默认 1（1..9）。 */
  rsiMeasureSamples?: number;
  temperature?: number;
  maxTokens?: number;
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
  /** 写范围锁（scope lock）：本次 run 允许写的沙箱内相对路径前缀列表。 */
  writeScope?: WriteScopeContract;
  /** AC-10：从该 callId 重跑（其后步骤置 skipped） */
  resumeFromCallId?: string;
  /** AC-10：与 resumeFromCallId 搭配的改参数重试 */
  overrideArguments?: Record<string, unknown>;
}
