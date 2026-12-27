/**
 * 模型目录同步的配置切片（env 契约 + 类型 + 解析）。
 *
 * 为什么单独成文件：`env.ts` 已触及 file-size 棘轮上限（ceiling 469），
 * AGENTS.md 明确要求「优先压代码净增或拆分，不抬 ceiling」。
 *
 * 由来（R82-C4 · 2026-12-27）：`MODEL_SOURCE_API_KEY` 这 4 行由提交 eadbbc8
 * 被动携带进 `env.ts`（非该单范围），使 `env.ts` 实测 473 行 > 上限 469，
 * 判据 `tests/self-upgrade/file-size-ratchet.test.ts` 直接红。按棘轮铁律
 * 「上限只能下调，不能上调」，正确修法是把这 4 行迁出到本切片，
 * 而非抬 ceiling —— 与 `env-agent-slice.ts` 同一模式（存量能力，不另起炉灶）。
 *
 * 语义零变化：`modelSourceApiKey` 仍是 `MODEL_SOURCE_API_KEY` 优先、
 * 空则回退 `OPENROUTER_API_KEY`（与迁出前逐字一致）。
 */

import { z } from 'zod';

/** 模型目录同步的 env 契约。 */
export const MODEL_SOURCE_SLICE_ENV_SCHEMA = {
  /** 模型目录同步专用 Key（智谱 coding 端点的 /models 需 Bearer 鉴权）；空则回退 OPENROUTER_API_KEY。 */
  MODEL_SOURCE_API_KEY: z.string().default(''),
} as const;

/** 模型目录同步配置字段（合并进 AppConfig）。 */
export interface ModelSourceSliceConfig {
  /** 模型目录同步实际使用的 Key（MODEL_SOURCE_API_KEY 优先，空则回退 openRouterApiKey）。 */
  modelSourceApiKey: string;
}

/** 从已校验的环境变量解析出本切片配置。 */
export function mapModelSourceSliceConfig(env: {
  MODEL_SOURCE_API_KEY: string;
  OPENROUTER_API_KEY: string;
}): ModelSourceSliceConfig {
  return {
    modelSourceApiKey: env.MODEL_SOURCE_API_KEY.trim() || env.OPENROUTER_API_KEY.trim(),
  };
}
