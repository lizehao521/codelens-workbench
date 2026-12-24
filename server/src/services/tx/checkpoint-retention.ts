/**
 * CheckpointService 证据链保留上限解析（从 checkpoint.service.ts 拆出：行数棘轮）。
 *
 * 口径（与 README / env 注释一致）：
 *  - 0 = 不限（Infinity）；
 *  - 缺省（undefined）或非法（负数 / 非有限）→ 缺省 20 run / 200 MB（保持旧行为）；
 *  - 其余按给定单位换算并向下取整（MB → 字节由 scale 传 1024*1024）。
 */
export interface RetentionLimits {
  maxRuns: number;
  maxBytes: number;
}

export const DEFAULT_RETENTION_MAX_RUNS = 20;
export const DEFAULT_RETENTION_MAX_BYTES = 200 * 1024 * 1024;

function limit(raw: number | undefined, fallback: number, scale = 1): number {
  if (raw === undefined || !Number.isFinite(raw) || raw < 0) return fallback;
  if (raw === 0) return Number.POSITIVE_INFINITY;
  return Math.floor(raw * scale);
}

/** 解析 CHECKPOINT_MAX_RUNS / CHECKPOINT_RETENTION_MB 为 prune() 的默认上限。 */
export function resolveRetentionLimits(maxRuns?: number, maxMb?: number): RetentionLimits {
  return {
    maxRuns: limit(maxRuns, DEFAULT_RETENTION_MAX_RUNS),
    maxBytes: limit(maxMb, DEFAULT_RETENTION_MAX_BYTES, 1024 * 1024),
  };
}

/**
 * prune() 显式 opts 上限归一（与配置口径一致，R25-C3）：
 *  - undefined / NaN → 用 retention 缺省；
 *  - 0 / 负数 → 不限（Infinity）—— 注释承诺「0 = 不限」；旧实现把 0 当「上限 0」→ 全淘汰，
 *    负数还会让 overflow 超出 runs.length → 越界读 undefined.run_id 抛 TypeError；
 *  - 正数 → 向下取整（Infinity 原样）。
 */
export function pruneLimit(raw: number | undefined, fallback: number): number {
  if (raw === undefined || Number.isNaN(raw)) return fallback;
  if (raw <= 0) return Number.POSITIVE_INFINITY;
  return Number.isFinite(raw) ? Math.floor(raw) : Number.POSITIVE_INFINITY;
}
