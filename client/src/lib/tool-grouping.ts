// 工具时间线分组 —— 同名连续 ≥3 次合并为组；异工具不合并；跨轮绝不合并
// 输入：单条 assistant 消息内按序的 tool 卡；输出：渲染块序列。

import type { ToolCallVM } from '../types';

export type ToolBlock =
  | { kind: 'single'; call: ToolCallVM }
  | { kind: 'group'; toolName: string; calls: ToolCallVM[] };

/** 连续同名合并的最小长度 */
export const GROUP_MIN_RUN = 3;

/**
 * 规则 1–5：只在单条消息内跑（天然不跨轮）；中间插入任何不同名调用即断流。
 */
export function buildToolBlocks(calls: ToolCallVM[]): ToolBlock[] {
  const blocks: ToolBlock[] = [];
  let i = 0;
  while (i < calls.length) {
    let j = i;
    while (j + 1 < calls.length && calls[j + 1].name === calls[i].name) j += 1;
    const run = calls.slice(i, j + 1);
    if (run.length >= GROUP_MIN_RUN) {
      blocks.push({ kind: 'group', toolName: run[0].name, calls: run });
    } else {
      for (const call of run) blocks.push({ kind: 'single', call });
    }
    i = j + 1;
  }
  return blocks;
}

/**
 * 「未成功数」唯一口径：failed + timeout。
 * rejected / skipped 是人为决策，明确不计入 —— 误计会让「我拒绝了 3 次」
 * 看起来像「Agent 错了 3 次」，是错误归因。
 */
export function countFailures(calls: ToolCallVM[]): number {
  return calls.filter((c) => c.status === 'failed' || c.status === 'timeout').length;
}
