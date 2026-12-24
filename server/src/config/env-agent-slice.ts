/**
 * 片4 跨会话召回 / 片6 预算降档的配置切片（env 契约 + 类型 + 解析）。
 *
 * 为什么单独成文件：`env.ts` 已触及 file-size 棘轮上限，AGENTS.md 明确要求
 * 「优先压代码净增或拆分，不抬 ceiling」。把新增的 5 个 env、类型与映射收敛到
 * 本切片，`env.ts` 侧只留 import / spread / extends 三处接线，净增可控。
 *
 * 默认全关（开关为空/0）：缺省不注入召回、不降档，保证既有路径逐字节零回归。
 * 布尔解析 `parseBool` 也由本文件导出（原在 env.ts，为腾出行数额度迁出，集中一处）。
 */

import { z } from 'zod';
import { parseQueryMode, type RecallQueryMode } from '../services/agent/recall-query.js';

/** 布尔环境变量解析：1/true/yes/on（大小写不敏感）= 真。 */
export function parseBool(raw: string): boolean {
  return ['1', 'true', 'yes', 'on'].includes(raw.trim().toLowerCase());
}

/** 片4 召回 + 片6 降档的 env 契约。 */
export const AGENT_SLICE_ENV_SCHEMA = {
  /** 召回注入开关；空/0 = 关闭（默认），注入段不进入 system prompt。 */
  AGENT_RECALL_ENABLED: z.string().default(''),
  /** 召回命中条数上限（1~10）。 */
  AGENT_RECALL_MAX_HITS: z.coerce.number().int().min(1).max(10).default(3),
  /** 召回注入段字符上限（0~4000；0 = 不限）。 */
  AGENT_RECALL_MAX_CHARS: z.coerce.number().int().min(0).max(4000).default(600),
  /** 召回查询模式：raw（整串）/ keywords（关键词化，默认）；非法值由 parseQueryMode 回落，不启动失败。 */
  AGENT_RECALL_QUERY_MODE: z.string().default('keywords'),
  /** 关键词模式下抽取的检索词条数上限（1~10，默认 6）。 */
  AGENT_RECALL_MAX_KEYWORDS: z.coerce.number().int().min(1).max(10).default(6),
  /** 降档开关；空/0 = 关闭（默认），行为与改动前一致。 */
  AGENT_BUDGET_DOWNGRADE_ENABLED: z.string().default(''),
  /** 触发降档的 token 预算占用比例（0~1，含等号）；默认 0.9。 */
  AGENT_BUDGET_DOWNGRADE_RATIO: z.coerce.number().min(0).max(1).default(0.9),
  /** 显式选择的绝对安全闸；0=关闭，保持其他工作流的历史默认。 */
  AGENT_HARD_MAX_ITERATIONS: z.coerce.number().int().min(0).max(10000).default(0),
  AGENT_HARD_WALL_CLOCK_MS: z.coerce.number().int().min(0).max(86_400_000).default(0),
  AGENT_HARD_TOKEN_BUDGET: z.coerce.number().int().min(0).max(10_000_000).default(0),
  /** 本机可信模式：命令白名单内的 exec 免审批（默认关）。 */
  AGENT_AUTO_APPROVE_EXEC: z.string().default(''),
  /** 更宽一档：连 exec 的两步确认也降为免审批（仅白名单命令 + 沙箱 cwd）。 */
  AGENT_AUTO_APPROVE_TWO_STEP: z.string().default(''),
} as const;

/** 片4/片6 配置字段（合并进 AppConfig）。 */
export interface AgentSliceConfig {
  /** 片4：跨会话召回注入开关（默认 false = 不注入，零回归）。 */
  agentRecallEnabled: boolean;
  /** 片4：召回命中条数上限。 */
  agentRecallMaxHits: number;
  /** 片4：召回注入段字符上限（0 = 不限）。 */
  agentRecallMaxChars: number;
  /** 片4：召回查询模式（raw | keywords，默认 keywords）。 */
  agentRecallQueryMode: RecallQueryMode;
  /** 片4：关键词模式下检索词条数上限（1~10，默认 6）。 */
  agentRecallMaxKeywords: number;
  /** 片6：预算触顶降档开关（默认 false = 不降档，零回归）。 */
  agentBudgetDowngradeEnabled: boolean;
  /** 片6：触发降档的预算占用比例（0~1，含等号）。 */
  agentBudgetDowngradeRatio: number;
  agentHardMaxIterations: number;
  agentHardWallClockMs: number;
  agentHardTokenBudget: number;
  agentAutoApproveExec: boolean;
  agentAutoApproveTwoStep: boolean;
}

/** 从已校验的环境变量解析出本切片配置。 */
export function mapAgentSliceConfig(env: {
  AGENT_RECALL_ENABLED: string;
  AGENT_RECALL_MAX_HITS: number;
  AGENT_RECALL_MAX_CHARS: number;
  AGENT_RECALL_QUERY_MODE: string;
  AGENT_RECALL_MAX_KEYWORDS: number;
  AGENT_BUDGET_DOWNGRADE_ENABLED: string;
  AGENT_BUDGET_DOWNGRADE_RATIO: number;
  AGENT_HARD_MAX_ITERATIONS: number;
  AGENT_HARD_WALL_CLOCK_MS: number;
  AGENT_HARD_TOKEN_BUDGET: number;
  AGENT_AUTO_APPROVE_EXEC: string;
  AGENT_AUTO_APPROVE_TWO_STEP: string;
}): AgentSliceConfig {
  return {
    agentRecallEnabled: parseBool(env.AGENT_RECALL_ENABLED),
    agentRecallMaxHits: env.AGENT_RECALL_MAX_HITS,
    agentRecallMaxChars: env.AGENT_RECALL_MAX_CHARS,
    agentRecallQueryMode: parseQueryMode(env.AGENT_RECALL_QUERY_MODE),
    agentRecallMaxKeywords: env.AGENT_RECALL_MAX_KEYWORDS,
    agentBudgetDowngradeEnabled: parseBool(env.AGENT_BUDGET_DOWNGRADE_ENABLED),
    agentBudgetDowngradeRatio: env.AGENT_BUDGET_DOWNGRADE_RATIO,
    agentHardMaxIterations: env.AGENT_HARD_MAX_ITERATIONS,
    agentHardWallClockMs: env.AGENT_HARD_WALL_CLOCK_MS,
    agentHardTokenBudget: env.AGENT_HARD_TOKEN_BUDGET,
    agentAutoApproveExec: parseBool(env.AGENT_AUTO_APPROVE_EXEC),
    agentAutoApproveTwoStep: parseBool(env.AGENT_AUTO_APPROVE_TWO_STEP),
  };
}