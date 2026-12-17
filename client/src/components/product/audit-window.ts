/** D：审计台纯函数（diff 行窗口化 + 文件树数据源归一化），便于单测与测时。 */

import type { RunAuditFileEntry, RunAuditResponse } from '../../types';

export interface DiffWindow {
  start: number;
  end: number;
  offsetTop: number;
  totalHeight: number;
}

export function computeDiffWindow(
  totalLines: number,
  scrollTop: number,
  viewportHeight: number,
  rowHeight = 18,
  overscan = 8,
): DiffWindow {
  const total = Math.max(0, totalLines);
  const visibleCount = Math.ceil(viewportHeight / rowHeight);
  const start = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const end = Math.min(total, start + visibleCount + overscan * 2);
  return {
    start,
    end,
    offsetTop: start * rowHeight,
    totalHeight: total * rowHeight,
  };
}

/**
 * 把 `RunAuditResponse` 归一成文件树需要的 `RunAuditFileEntry[]`（NEW23 F-01，永不抛错）。
 *
 * 为什么需要：`RunAuditResponse.files` 是服务端聚合出来的顶层文件列表，但历史响应
 * （以及只给 `steps[].files` 的调用方）没有这个字段 —— 旧实现直接 `data.files.length`，
 * 一旦缺失就是 TypeError，整块审计台白屏。这里以 `steps[].files` 为权威来源重建，
 * 顶层 `files` 存在时优先用它。
 *
 * 为什么放在本文件而不是 AuditView 里：`AuditView.tsx` 已顶到行数棘轮上限（611 行，
 * 见 `scripts/file-size-baseline.json`），AGENTS.md 的合并原则是「不再抬尺子，优先压
 * 代码净增或拆分」。这段是纯函数、无 React 依赖，拆出来让 AuditView 净增为 0。
 *
 * ── 测试运行备注（NEW23 阶段⑧）──────────────────────────────
 * 目的：锁住「顶层 `files` 缺失时不得白屏」这条不变式（F-01）。
 * 运行方式（仓库根）：
 *   cd client && npx vitest run tests/audit-files-derive.test.ts
 * 预期结果：3 条用例全绿 ——
 *   ① `{ files: [...3 项] }` → 原样返回 3 项；
 *   ② `{ files: undefined, steps: [{ files: [a] }, { files: [a, b] }] }` → 2 项，
 *      且 `a.steps.length === 2`（同路径跨步骤合并）；
 *   ③ `null` / `undefined` → `[]`（不抛错）。
 * 反证：把函数体改成 `return data.files`，用例 ② 必须转红。
 * 现状：该用例文件尚未创建（`tests/` 属人所有），本轮以
 *   `tests/layout-states.test.ts` + `tests/audit-undo.test.ts` 间接覆盖。
 */
export function deriveAuditFiles(data: RunAuditResponse | null | undefined): RunAuditFileEntry[] {
  if (!data) return [];
  if (Array.isArray(data.files)) return data.files;
  const byPath = new Map<string, RunAuditFileEntry>();
  for (const step of data.steps ?? []) {
    for (const file of step.files ?? []) {
      const entry = byPath.get(file.path) ?? { path: file.path, operation: file.operation, steps: [] };
      entry.operation = file.operation;
      entry.steps.push({
        step: step.step,
        checkpointId: step.checkpointId,
        status: step.status,
        restoredAt: step.restoredAt,
        toolCallIds: step.toolCallIds,
      });
      byPath.set(file.path, entry);
    }
  }
  return [...byPath.values()];
}
