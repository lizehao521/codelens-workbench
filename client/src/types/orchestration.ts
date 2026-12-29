/**
 * 模型编排的客户端门面（思考深度档位 / 槽位 / 成本 / 降级事件）。
 *
 * 类型唯一来源是跨端契约 `@contracts/*`（即 `server/src/types/contracts/*`）：
 *  - `ThinkingLevel` 来自 `@contracts/session`；
 *  - `SlotConfig` / `SlotDegradeReason` / `SlotDegradedPayload` / `RunDegradedSlot` /
 *    `SlotUsageSummary` / `ReasonerUsageSummary` / `ReasonerSetting` 来自 `@contracts/slots`；
 *  - `ServerSession` / `RunReport` / `AgentStreamRequest` 的字段已直接并入
 *    `types/index.ts` 或由 `@contracts/agent-stream` 导出（不再使用声明合并补丁）。
 *
 * 本文件只保留浏览器运行时档位常量与归一化逻辑，不重复定义任何契约类型。
 */
import type { ThinkingLevel } from '@contracts/session';

export type { ThinkingLevel } from '@contracts/session';
export type {
  SlotConfig,
  SlotDegradeReason,
  SlotDegradedPayload,
  RunDegradedSlot,
  SlotUsageSummary,
  ReasonerUsageSummary,
  ReasonerSetting,
} from '@contracts/slots';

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
