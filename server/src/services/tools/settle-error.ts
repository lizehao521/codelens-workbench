/**
 * 工具结算错误的**自有码**与判定（从 executor.service.ts 拆出，NEW13）。
 *
 * ── 为什么要有这个模块 ────────────────────────────────────────
 * `Promise.race([handler, timeout, aborted])` 三条腿里，**谁结算**必须由码决定，
 * 不能由「消息里有没有 abort 五个字母」决定。旧判定是
 * `outerSignal.aborted || /abort/i.test(message)`，于是任何消息里带 abort 的
 * **实现错误**（`abort transaction failed`、上游文案 `request aborted by proxy`）
 * 都被改写成本工具自己的「任务已被用户中止」：kind 记 internal、retryable 记 false。
 * 后果不是文案难看，而是归因错位 —— 实现缺陷在归因眼里变成用户动作，
 * 下一轮 RSI 不会把它算进 Update（手册 7.6 记的是同一类代价）。
 *
 * 拆成独立模块还有第二个理由：行数棘轮。executor.service.ts 的 ceiling 是 754，
 * 改前 753 —— 只剩 1 行余量。按 AGENTS.md §4「优先压净增或拆分，不抬 ceiling」，
 * 这里选择把判定逻辑搬出来，而不是把 ceiling 抬上去。
 *
 * ── 本文件的测试备注（目的 / 运行方式 / 预期结果）───────────────
 * 1. 目的：钉住「按码分类」这条不变式：
 *    (a) `isTaskAbort(new Error('abort transaction failed'), 未中止的 signal)` 必须为 **false**
 *        —— 消息里出现 abort 不等于中止；
 *    (b) `isTaskAbort(tagToolError(new Error('x'), ERR_TOOL_ABORTED), 未中止)` 必须为 **true**；
 *    (c) `isTaskAbort(new DOMException('x','AbortError'), 未中止)` 必须为 **true**
 *        （handler 内部 fetch 中止走这条）；
 *    (d) `isTaskAbort(任意错误, 已中止的 signal)` 必须为 **true**（signal 是权威来源）。
 * 2. 运行方式（仓库根）：`cd server && npx vitest run tests/settle-error.test.ts`
 *    （该判据尚未进 `tests/`：`tests/` 属 D4，需人 promote；草稿见
 *    `server/candidates/new13-settle-error.candidate.ts`）。
 * 3. 预期结果：4 例全绿；把 `isTaskAbort` 的中止判定改回 `/abort/i.test(message)`，
 *    第 (a) 例必须转红 —— 红了才说明判据钉的是行为。
 */

/** 超时腿的自有码（与工具结果里的 `code:'TOOL_TIMEOUT'` 同名但用途不同：这是**结算**标记）。 */
export const ERR_TOOL_TIMEOUT = 'ERR_TOOL_TIMEOUT';
/** 中止腿的自有码。 */
export const ERR_TOOL_ABORTED = 'ERR_TOOL_ABORTED';

/** 给错误打码：不改消息，只加一个可判定字段（不覆盖已有 code 语义时也安全）。 */
export function tagToolError(err: Error, code: string): Error {
  return Object.assign(err, { code });
}

/**
 * 中止判定：先看任务级 signal（权威来源），再看错误的**码 / 名字**。
 * `AbortError` / `ABORT_ERR` 是 DOM 与 fetch 的标准中止形状，所以认名字与码，不认文案。
 */
export function isTaskAbort(err: unknown, outerSignal: AbortSignal): boolean {
  if (outerSignal.aborted) return true;
  const e = err as { code?: unknown; name?: unknown } | null | undefined;
  if (e?.code === ERR_TOOL_ABORTED) return true;
  return e?.name === 'AbortError' || e?.code === 'ABORT_ERR';
}