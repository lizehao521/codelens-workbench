/**
 * fs.write `replace` 的命中扫描（纯函数，无 IO）。
 *
 * 抽离动机：这是 replace 最易错、也最值得单测的一段；原实现把 40 余行扫描
 * 逻辑内联在工具 handler 里，使 fs-write.tool.ts 越过行数棘轮（只许缩）。
 * 语义与原实现逐字对齐，改动只在「边界防御」：needle 为空串时直接返回
 * 0 命中，杜绝 `indexOf('')` 永不前进的死循环（工具层已显式拒绝空
 * oldText，这里再兜一层，避免未来复用时踩坑）。
 *
 * 测试运行备注（完整版见 docs/agent/RSI-REVIEW-TEST-NOTES-2026-12-10.md）：
 *   目的：钉住「原样优先 / 0 命中归一化兜底 / 多形态即歧义 / 行列定位」四条契约；
 *   方式：`cd server && node node_modules/vitest/vitest.mjs run
 *         tests/self-upgrade/fs-replace-match-count.test.ts
 *         tests/self-upgrade/fs-write-error-next-action.test.ts`；
 *   预期：exit 0 全绿；空 oldText 仍由工具层返回 TOOL_INVALID_ARGS。
 */

export interface ReplaceScanHit {
  readonly line: number;
  readonly col: number;
}

export interface ReplaceScanResult {
  readonly count: number;
  readonly index: number;
  readonly matches: readonly ReplaceScanHit[];
  readonly needle: string;
  /**
   * true 表示「CRLF/LF 两种形态都能命中」这一歧义**来自形态**，而不是同一形态多处。
   * 与 count 分开的理由：旧实现用 `count: 2` 当哨兵，于是 3 处真实命中会被回执说成 2 处 ——
   * 命中数是模型唯一能核对的量，不能拿来做标志位。
   */
  readonly ambiguous: boolean;
}

/** 行首偏移（以 '\n' 为界，O(n)，只建一次）。 */
function lineStartsOf(text: string): number[] {
  const starts: number[] = [0];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

/** 命中偏移 → 1-based 行/列（对 lineStarts 二分，O(log 行数)）。 */
export function locateLineCol(lineStarts: readonly number[], pos: number): { line: number; col: number } {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid]! <= pos) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, col: pos - lineStarts[lo]! + 1 };
}

/** 单一 needle 的全部命中（空 needle 返回 0 命中，绝不进入死循环）。 */
export function collectHits(original: string, needle: string, lineStarts: readonly number[]): ReplaceScanResult {
  if (needle.length === 0) return { count: 0, index: -1, matches: [], needle, ambiguous: false };
  let count = 0;
  let index = -1;
  let from = 0;
  const matches: ReplaceScanHit[] = [];
  // 位置只用于回执定位：留前 5 个即可。常见子串（如 "a"）在 16MB 文件里可命中百万次，
  // 全量 push 会把内存与错误消息一起撑爆（歧义判定只需要 count ≥ 2）。
  const MAX_KEPT = 5;
  for (;;) {
    const hit = original.indexOf(needle, from);
    if (hit === -1) break;
    if (++count === 1) index = hit;
    if (matches.length < MAX_KEPT) matches.push(locateLineCol(lineStarts, hit));
    from = hit + needle.length;
  }
  return { count, index, matches, needle, ambiguous: false };
}

/**
 * replace 的完整扫描：先按原样找；原样 0 命中才做 CRLF/LF 归一化兜底；
 * 归一化后出现多于一种有效形态即视为歧义（count=2 哨兵，不猜位置）。
 */
export function scanReplace(original: string, oldText: string): ReplaceScanResult {
  const lineStarts = lineStartsOf(original);
  const exact = collectHits(original, oldText, lineStarts);
  if (exact.count > 0 || oldText.length === 0) return exact;
  const normalized = [...new Set([oldText.replace(/\r\n/g, '\n'), oldText.replace(/\r?\n/g, '\r\n')])]
    .filter((candidate) => candidate !== oldText)
    .map((candidate) => collectHits(original, candidate, lineStarts))
    .filter((hit) => hit.count > 0);
  const only = normalized[0];
  if (normalized.length === 1 && only && only.count === 1) return only;
  if (normalized.length > 0) {
    // 真实命中数取各形态的**上界**：同一偏移可能同时被两种形态命中，相加会重复计数。
    const hitCount = Math.max(...normalized.map((hit) => hit.count));
    return { count: hitCount, index: -1, matches: [], needle: oldText, ambiguous: true };
  }
  return exact;
}/*
 * ── 测试运行备注（RSI 审查 NEW15 增补，覆盖 replace 的「命中数」契约）──────────
 * 测试目的：
 *   1. 精确命中：同一形态多处 → count 必须等于真实命中数（3 处就是 3，已由 C3 钉住）；
 *   2. CRLF 兜底：LF 片段在 CRLF 文件里能命中（C6），且单处命中时必须**放行**（ambiguous=false）；
 *   3. 形态歧义：CRLF/LF 两种形态各命中一处时，必须返回 ambiguous=true、index=-1，
 *      且 count 是各形态命中数的**上界**而不是哨兵 2 —— 回执里的数字要能被外部核对。
 * 运行方式（仓库根）：
 *   cd server && node node_modules/vitest/vitest.mjs run tests/self-upgrade/fs-write-replace.test.ts
 *   探针（不经 vitest，直接看纯函数输出）：
 *   cd server && node --experimental-transform-types --input-type=module -e \
 *     "const m=await import('./src/tools/builtin/fs-replace-scan.ts'); \
 *      console.log(m.scanReplace('x\r\nx\r\nx\r\n','x\n').count)"   // 预期 3
 * 预期结果：
 *   · 上述 vitest 文件 8/8 通过（C1–C6 + 边界）；
 *   · 探针输出 3；把 `Math.max(...normalized.map(...))` 改回 `count: 2`，探针应打印 2（反证：这就是修复前）。
 * 与 fs-write 的关系：调用点在 `fs-write.tool.ts` 的 replace 分支，后者行数已顶到棘轮上限
 *   （352/352），因此备注统一留在这里，避免为了加注释去抬尺子。
 */