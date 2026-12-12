/**
 * RSI 类型定义
 *
 * 从 seed-agent-loop.ts 拆分而来，集中管理所有 TypeScript 接口。
 */

import { EvalMeasurement } from '../lib/eval-state.js';

/** 基础设施噪声统计 */
export interface StreamNoise {
  requests: number;
  timeouts: number;
  totalMs: number;
  maxMs: number;
}

/** 单轮测量历史 */
export interface EvalHistoryEntry {
  round: number;
  passed: number;
  total: number;
  score: number;
}

/** 任务模式枚举 */
export type TaskMode =
  | 'demo'
  | 'self'
  | 'depth'
  | 'forge'
  | 'code'
  | 'propose'
  | 'auto';

/** RSI 运行配置 */
export interface RsiConfig {
  target: number;
  mode: TaskMode;
  sessionId: string | null;
  onlyIdx: number | null;
  probeCodeMode: boolean;
  depthMode: boolean;
  forgeMode: boolean;
  codeMode: boolean;
  proposeMode: boolean;
  autoMode: boolean;
  selfMode: boolean;
}

/** HTTP 响应结构 */
export interface ApiResponse<T = any> {
  ok: boolean;
  data?: T;
  error?: string;
}

/** Judge 运行记录 */
export interface JudgeRun {
  id: number;
  verdict: string;
  score: number;
  coverage: number;
}

/** RSI 代际运行记录 */
export interface RsiRun {
  id: number;
  generation: number;
  prev_generation: number | null;
  verdict: string;
  exit_code: number | null;
  reasons_json: string;
}

/** 归因经验记录 */
export interface Attribution {
  id: number;
  policy_version: number;
  lesson: string | null;
}

/** RSI 概览响应 */
export interface RsiOverview {
  judgeRuns: JudgeRun[];
  rsiRuns: RsiRun[];
  attributions: Attribution[];
}

/** 会话状态 */
export interface SessionState {
  sessionId: string | null;
  feedback: string;
  attempted: Set<string>;
  evalHistory: EvalHistoryEntry[];
  evalBaseline: EvalMeasurement | null;
  starts: number[];
  streamNoise: StreamNoise;
}

/** 任务选择结果 */
export interface TaskPick {
  task: string;
  id: string;
  why: string;
}

/** 干活轮结果 */
export interface WorkRoundResult {
  sse: string;
  sessionId: string | null;
  durationMs: number;
}

/** 采样轮结果 */
export interface ProbeRoundResult {
  okSamples: number;
  durationMs: number;
}

/** 代际测量结果 */
export interface GenerationMeasurement {
  measured: EvalMeasurement;
  prevScore: number;
  delta: number;
}