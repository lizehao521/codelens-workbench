/**
 * R91-C1 测试辅助 —— `markFinished` 桩的「驼峰 patch → 下划线列」映射（唯一一份实现）。
 *
 * 为什么抽成 helper：`ToolCallRepository.markFinished(id, fields)` 的入参是**驼峰**键名
 * （`errorKind` / `errorMsg` / `resultRef` / `resultSummary`），而 `ToolCallRow` 的列是**下划线**
 * （`error_kind` / `error_msg` / `result_ref` / `result_summary`）。测试桩里直接
 * `Object.assign(r, patch)` 会把驼峰键写到行上，断言 `row.error_kind` 永远读到 null —— **假绿**源。
 *
 * 这份映射散落在 12 个测试文件里各写一遍，既重复又会被行数棘轮卡住（存量豁免只许缩）。
 * 抽成一份后，每个桩只需一行 `applyCamelToSnake(row, patch)`。
 *
 * 只在测试里用（`server/tests/**`），不进生产代码。
 */
export function applyCamelToSnake(row: unknown, patch: Record<string, unknown> | undefined): void {
  if (!row || !patch) return;
  const target = row as Record<string, unknown>;
  const keys: Array<[string, string]> = [
    ['errorKind', 'error_kind'],
    ['errorMsg', 'error_msg'],
    ['resultRef', 'result_ref'],
    ['resultSummary', 'result_summary'],
  ];
  for (const [camel, snake] of keys) {
    if (patch[camel] !== undefined) target[snake] = patch[camel];
  }
}
