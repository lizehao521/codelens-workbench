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
  /**
   * 绝对安全闸。2026-12-25（A′，v2.78.1）起**默认开**：迭代 200 轮 / 墙钟 30 分钟。
   *
   * 落点为什么在这里：`createBudget()` 的入参由唯一生产调用点
   * （`agent-loop.service.ts` 的 `prepareSession`）显式透传 `config.agentHard*`，
   * 而 `loop-budget.ts::createBudget` 的 `...overrides` 在末位展开、会覆盖函数内默认值
   * ——改 `loop-budget.ts` 的默认值等于改了一层永远不生效的兜底（2026-12-24 评审 P0）。
   * 因此真正的默认值只有这一个来源：本文件的 schema 默认值。
   *
   * 0 仍表示「关闭该道闸」（运维可显式放开），语义与改造前逐字相同。
   */
  AGENT_HARD_MAX_ITERATIONS: z.coerce.number().int().min(0).max(10000).default(200),
  AGENT_HARD_WALL_CLOCK_MS: z.coerce.number().int().min(0).max(86_400_000).default(1_800_000),
  /** token 闸仍默认关（0）：它与成本策略耦合，默认收紧会改掉既有计费会话的收口语义。 */
  AGENT_HARD_TOKEN_BUDGET: z.coerce.number().int().min(0).max(10_000_000).default(0),
  /** 本机可信模式：命令白名单内的 exec 免审批（默认关）。 */
  AGENT_AUTO_APPROVE_EXEC: z.string().default(''),
  /** 更宽一档：连 exec 的两步确认也降为免审批（仅白名单命令 + 沙箱 cwd）。 */
  AGENT_AUTO_APPROVE_TWO_STEP: z.string().default(''),
  /**
   * R11：v4.1 演化手册运行时注入开关；`off` / `summary` / `full`。
   * 非法值由消费侧回落 `summary`（不启动失败）；`nodeEnv==='test'` 时默认 off（沿用 exemplar 先例）。
   */
  AGENT_PLAYBOOK_INJECT: z.string().default('summary'),
  /** R11：手册注入段 token 预算上限（200–4000；越界/非数字由解析层回落默认 900）。 */
  AGENT_PLAYBOOK_MAX_TOKENS: z.string().default('900'),
  /** R11：手册文件路径（相对仓库根；绝对路径拒绝，消费侧 fail-closed）。 */
  AGENT_PLAYBOOK_PATH: z.string().default('docs/agent/CODELENS-EVOLUTION-PLAYBOOK-v4.md'),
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
  /** R11：手册注入开关原始值（off / summary / full；非法值消费侧回落 summary）。 */
  agentPlaybookInject: string;
  /** R11：手册注入段 token 预算上限（200–4000，越界/非数字回落 900）。 */
  agentPlaybookMaxTokens: number;
  /** R11：手册文件路径（相对仓库根）。 */
  agentPlaybookPath: string;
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
  AGENT_PLAYBOOK_INJECT: string;
  AGENT_PLAYBOOK_MAX_TOKENS: string;
  AGENT_PLAYBOOK_PATH: string;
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
    agentPlaybookInject: env.AGENT_PLAYBOOK_INJECT.trim(),
    agentPlaybookMaxTokens: parsePlaybookMaxTokens(env.AGENT_PLAYBOOK_MAX_TOKENS),
    agentPlaybookPath: env.AGENT_PLAYBOOK_PATH.trim(),
  };
}

/** R11：手册预算解析；非数字 / 越界（200–4000）回落默认 900 + warn，不启动失败。 */
const PLAYBOOK_MAX_TOKENS_DEFAULT = 900;
const PLAYBOOK_MAX_TOKENS_MIN = 200;
const PLAYBOOK_MAX_TOKENS_MAX = 4000;

function parsePlaybookMaxTokens(raw: string): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < PLAYBOOK_MAX_TOKENS_MIN || n > PLAYBOOK_MAX_TOKENS_MAX) {
    console.warn(
      `[env] AGENT_PLAYBOOK_MAX_TOKENS=${JSON.stringify(raw)} 越界/非数字，回落默认 ${PLAYBOOK_MAX_TOKENS_DEFAULT}`,
    );
    return PLAYBOOK_MAX_TOKENS_DEFAULT;
  }
  return Math.trunc(n);
}
