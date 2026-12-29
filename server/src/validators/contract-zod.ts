/**
 * zod 校验器与跨端契约的桥：字段取值范围从 `types/contracts/*` 派生，避免 schema 手写一份。
 */
import { z } from 'zod';
import { THINKING_LEVEL_VALUES } from '../types/contracts/session.js';

/** 思考档位校验：值域取自 THINKING_LEVEL_VALUES（0|1|2|3，输出类型即 ThinkingLevel）。 */
export const ThinkingLevelSchema = z.union([
  z.literal(THINKING_LEVEL_VALUES[0]),
  z.literal(THINKING_LEVEL_VALUES[1]),
  z.literal(THINKING_LEVEL_VALUES[2]),
  z.literal(THINKING_LEVEL_VALUES[3]),
]);
