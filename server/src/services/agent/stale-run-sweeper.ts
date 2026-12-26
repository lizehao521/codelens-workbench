/**
 * 陈旧 run 自愈（新模块，2026-12-19）。
 *
 * ── 为什么要有它 ────────────────────────────────────────────────
 * tool_call / agent_run 的终态只能由「跑完这条链」的进程写入。进程被杀、
 * 容器被回收、宿主被冻结，或者链条某处僵死，都会留下永久 'running' 的行：
 *   · `agent_runs.status='running'` —— 会话页永远显示「正在思考」，占槽不归还；
 *   · `tool_calls.status='running'` —— 审计链永远缺一条结局，回灌证据自相矛盾。
 * 这些行没有任何代码路径会再碰它们（它们只由「跑完这条链」的进程收尾，而那个进程已经
 * 不在了；仓库里曾有的 `listPendingBySession` 从未被任何 recovery 路径接线，已随本轮删除），
 * 只能由**时间**来结案：超过阈值仍非终态 → 判为超时/中止。
 *
 * 阈值取宽（run 10 分钟 / tool_call 5 分钟）：run 的合法长尾（上游慢、工具慢）远小于它，
 * 真在跑的 run 不会被误杀 —— 自愈只结案「时间上已经不可能还活着」的行。
 *
 * 覆盖见 `server/tests/tool-timeout-closure.test.ts`（陈旧行结案 / 新鲜行不动）。
 */

import type { Db } from '../../repositories/db.js';

/** run 超过 10 分钟仍是 running 才结案（默认兜底，调用方可覆盖）。 */
export const DEFAULT_STALE_RUN_MS = 10 * 60 * 1000;
/** tool_call 超过 5 分钟仍非终态才结案。 */
export const DEFAULT_STALE_TOOL_MS = 5 * 60 * 1000;

export interface SweepOptions {
  runStaleMs?: number;
  toolStaleMs?: number;
  now?: number;
}

export interface SweepResult {
  runs: number;
  toolCalls: number;
}

/**
 * 把「时间上已经不可能还在跑」的行收尾成终态。幂等；纯 SQL，无外部依赖。
 *  · tool_calls: pending/running → timeout（error_kind='timeout'）
 *  · agent_runs:  running → aborted（ended_at 补齐，state_json.status 同步改写）
 */
export function sweepStaleRuns(db: Db, opts: SweepOptions = {}): SweepResult {
  const now = opts.now ?? Date.now();
  const runStaleMs = opts.runStaleMs ?? DEFAULT_STALE_RUN_MS;
  const toolStaleMs = opts.toolStaleMs ?? DEFAULT_STALE_TOOL_MS;

  const toolCutoff = now - toolStaleMs;
  const runCutoff = now - runStaleMs;

  const toolRes = db.run(
    `UPDATE tool_calls
        SET status = 'timeout',
            error_kind = 'timeout',
            error_msg = COALESCE(error_msg, '工具调用在超时窗口内未收口（进程中断或 handler 永挂），已由自愈清理结案'),
            ended_at = COALESCE(ended_at, ?),
            duration_ms = MAX(0, ? - COALESCE(started_at, created_at))
      WHERE status IN ('pending', 'running')
        AND COALESCE(started_at, created_at) < ?`,
    [now, now, toolCutoff],
  );

  // state_json 由 JS 改写（不依赖 SQLite 的 JSON1 扩展）；只动 status/endedAt/finishReason。
  const staleRuns = db.all<{ run_id: string; state_json: string }>(
    `SELECT run_id, state_json FROM agent_runs WHERE status = 'running' AND started_at < ?`,
    [runCutoff],
  );
  let runs = 0;
  for (const row of staleRuns) {
    let state = row.state_json;
    try {
      const parsed = JSON.parse(row.state_json || '{}') as Record<string, unknown>;
      parsed.status = 'aborted';
      parsed.finishReason = 'stale_swept';
      parsed.endedAt = now;
      state = JSON.stringify(parsed);
    } catch (err) {
      // state_json 损坏：保留原样，只改 status/ended_at 列；留痕便于追查坏行来源。
      console.warn(`[stale-run-sweeper] run ${row.run_id} 的 state_json 损坏，保留原样:`, err instanceof Error ? err.message : err);
    }
    runs += db.run(
      `UPDATE agent_runs SET status = 'aborted', ended_at = COALESCE(ended_at, ?), state_json = ? WHERE run_id = ? AND status = 'running'`,
      [now, state, row.run_id],
    ).changes;
  }

  return { runs, toolCalls: toolRes.changes };
}
