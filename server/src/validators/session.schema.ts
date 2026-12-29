/** Session endpoint validation (spec 3.3.4-3.3.10). */

import { z } from 'zod';
import { PATCH_SESSION_FIELDS } from '../types/contracts/session.js';
import { ThinkingLevelSchema } from './contract-zod.js';

export const CreateSessionSchema = z.object({
  provider: z.string().min(1).max(64),
  model: z.string().min(1).max(128),
  title: z.string().trim().min(1).max(200).optional(),
});

export const RecoverSessionSchema = z.object({
  recoveryCode: z
    .string()
    .regex(/^[A-HJ-NP-Z2-9]{8}$/, '恢复码为 8 位，剔除易混字符 0/O/1/I'),
  deviceToken: z.string().max(256).optional(),
});

export const PatchSessionSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    provider: z.string().min(1).max(64).optional(),
    model: z.string().min(1).max(128).optional(),
    thinkingLevel: ThinkingLevelSchema.optional(),
    /** 片4：归档分组维度（空串归一为「默认」）。 */
    project: z.string().trim().max(64).optional(),
  })
  .refine((value) => PATCH_SESSION_FIELDS.some((key) => value[key] !== undefined), {
    message: `至少提供一个字段：${PATCH_SESSION_FIELDS.join(' / ')}`,
  });

export const SessionListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
  /** 片4：按项目分组过滤（空/未传 = 全部）。 */
  project: z.string().trim().max(64).optional(),
});

export const SessionIdParamSchema = z.object({
  id: z.string().uuid(),
});
