/**
 * 跨端契约单一来源（批次 2.2）：会话相关共享类型与字段清单。
 *
 * 约束：
 *  - 本文件必须保持纯类型/纯常量（不得 import node:*、zod 或任何服务端运行时模块），
 *    因为客户端以 type-only 方式引用（`@contracts/*` → server/src/types/contracts/*）；
 *  - 服务端 zod schema 与客户端 `client/src/types` 的字段/枚举只能从这里取，
 *    不得再各写一份（防止再次出现 `patchSession.channelMode` 幽灵字段）。
 */

/** 执行通道偏好：auto = 跟随服务端能力探测。 */
export const CHANNEL_MODES = ['auto', 'native', 'react'] as const;
export type ChannelMode = (typeof CHANNEL_MODES)[number];

/** 思考深度档位：0=无 / 1=少 / 2=中 / 3=多（与 sessions.thinking_level 同集合）。 */
export const THINKING_LEVEL_VALUES = [0, 1, 2, 3] as const;
export type ThinkingLevel = (typeof THINKING_LEVEL_VALUES)[number];

/** 契约不变量：档位是连续整数区间 [min, max]（判据 tests/contracts-ssot.test.ts 钉住）。 */
export const THINKING_LEVEL_MIN = Math.min(...THINKING_LEVEL_VALUES);
export const THINKING_LEVEL_MAX = Math.max(...THINKING_LEVEL_VALUES);

/** 把数值夹取到契约档位范围（服务端思考档位三层融合后的 clamp 口径）。 */
export function clampThinkingLevel(value: number): ThinkingLevel {
  return Math.max(THINKING_LEVEL_MIN, Math.min(THINKING_LEVEL_MAX, value)) as ThinkingLevel;
}

/** `PATCH /api/v1/sessions/:id` 可更新字段（服务端 PatchSessionSchema 与客户端 patchSession 共用）。 */
export const PATCH_SESSION_FIELDS = ['title', 'provider', 'model', 'thinkingLevel', 'project'] as const;
export type PatchSessionField = (typeof PATCH_SESSION_FIELDS)[number];

/** PATCH /api/v1/sessions/:id 请求体。注意：`channelMode` 不是可更新字段（服务端 schema 无此项）。 */
export interface PatchSessionInput {
  title?: string;
  provider?: string;
  model?: string;
  thinkingLevel?: ThinkingLevel;
  project?: string;
}
