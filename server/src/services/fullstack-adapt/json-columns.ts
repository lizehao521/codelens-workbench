/**
 * fullstack-adapt JSON 列降级解析（与 code-review report.repository.ts 的 parseJsonOr 同口径）。
 *
 * DB JSON 列损坏时降级读取——解析失败记 warn 并返回 fallback，避免整条读路径因单列脏数据 500。
 */
export function parseJsonOr<T>(raw: string, fallback: T, label: string): T {
  try {
    return JSON.parse(raw) as T;
  } catch (err) {
    console.warn(`[adapt.repository] ${label} JSON 解析失败，降级返回 fallback`, err);
    return fallback;
  }
}
