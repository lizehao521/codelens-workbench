/**
 * work-proposal 的新提案来源（真·自生工作）：从「运行痕迹」里**聚合**出该修的活。
 *
 * 与 backlog-open 的分工：backlog 是逐条事故痕（多半是伪待办，见 work-proposal.residue.ts），
 * 这三个源回答的是另一个问题 ——「哪一类失败在反复 / 哪件工具在烂 / 用量在怎么走」。
 * 只有跨过阈值的**模式**才成提案：单次事故是噪音，重复出现的模式才是该做的活。
 *
 *   run-health  ：`agent_runs` 最近 RUN_DAYS 天（最多 RUN_MAX_ROWS 条）的失败模式
 *                  → 按 `status` + `state_json.finishReason` 分组；同组 >= RUN_MIN_FAILURE 次成提案
 *   tool-health ：`tool_calls` 最近 TOOL_DAYS 天按 tool_name 聚：调用量 >= TOOL_MIN_CALLS 且
 *                  失败率（failed / timeout / rejected 占全部调用）>= TOOL_FAIL_RATE 成提案
 *   token-trend ：`messages.tokens` 按（本地）日聚：最近日用量 >= TOKEN_MIN_DAILY 且
 *                  达到其余日均的 TOKEN_SPIKE_FACTOR 倍 → 用量趋势越线成提案
 *
 * 去重（关键）：`title` 只写**模式身份**（例：`run 健康：aborted / finishReason=aborted 反复失败`），
 * 会变的数字全放 `why` —— 否则每轮扫描数字一变就成了新提案，(source,title) 唯一索引形同虚设。
 */

import type { Db } from '../../repositories/db.js';
import type { ProposalCandidate } from './work-proposal.service.js';
import { localDayKey } from '../proactive/budget.service.js';

/** 毫秒/天。 */
const MS_PER_DAY = 86_400_000;

/** run-health：窗口天数 / 报入上限条数 / 同模式最少出现次数。 */
export const RUN_DAYS = 14;
export const RUN_MAX_ROWS = 50;
export const RUN_MIN_FAILURE = 2;

/** tool-health：窗口天数 / 最少调用量 / 失败率线。 */
export const TOOL_DAYS = 14;
export const TOOL_MIN_CALLS = 3;
export const TOOL_FAIL_RATE = 0.25;

/** token-trend：窗口天数 / 单日最少用量 / 峰/均比线。 */
export const TOKEN_DAYS = 7;
export const TOKEN_MIN_DAILY = 2_000;
export const TOKEN_SPIKE_FACTOR = 2;

export interface SourceScanOpts {
  /** 「现在」毫秒（测试注入）；缺省 Date.now()。 */
  now?: number;
  windowDays?: number;
}

function sinceOf(opts: SourceScanOpts, days: number): number {
  const now = opts.now ?? Date.now();
  const windowDays = opts.windowDays ?? days;
  return now - windowDays * MS_PER_DAY;
}

/** 百分数（一位小数），落进 why 的可读证据。 */
function percent(n: number, total: number): string {
  if (total <= 0) return '0%';
  return `${((n / total) * 100).toFixed(1)}%`;
}

/** 从 state_json 里取 finishReason（解析失败 → 'unknown'；缺陷不抛错）。 */
export function finishReasonOf(stateJson: string | null): string {
  if (!stateJson) return 'unknown';
  try {
    const parsed = JSON.parse(stateJson) as { finishReason?: string };
    const reason = parsed.finishReason;
    return typeof reason === 'string' && reason.length > 0 ? reason : 'unknown';
  } catch {
    return 'unknown';
  }
}

interface RunGroup {
  key: string;
  status: string;
  reason: string;
  hits: number;
}

/**
 * job ③：run 健康 —— 最近 N 天失败的 run 按「status × finishReason」聚出的反复模式。
 * 只读聚合，不逐条事故提案（那是 backlog 的老毛病）。
 */
export function scanRunHealth(db: Db, opts: SourceScanOpts = {}): ProposalCandidate[] {
  const since = sinceOf(opts, RUN_DAYS);
  const rows = db.all<{ run_id: string; status: string; state_json: string; started_at: number }>(
    `SELECT run_id, status, state_json, started_at FROM agent_runs
      WHERE started_at >= ? ORDER BY started_at DESC LIMIT ${String(RUN_MAX_ROWS)}`,
    [since],
  );
  const total = rows.length;
  if (total === 0) return [];
  // R20-C4（P-15）：LIMIT 截断时 rows.length 不是窗口内总次数 —— 另查 COUNT(*) 拿真窗口总数，
  // 越上限就在 why 里明说「共 N 次 / 仅最近 50 次参与聚合」，别把 50 冒充成窗口总量。
  const windowTotal = db.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM agent_runs WHERE started_at >= ?`,
    [since],
  )?.n ?? total;
  const truncated = windowTotal > total;
  const groups: RunGroup[] = [];
  for (const row of rows) {
    if (row.status !== 'error' && row.status !== 'aborted') continue;
    const reason = finishReasonOf(row.state_json);
    const key = `${row.status}/${reason}`;
    const found = groups.find((g) => g.key === key);
    if (found) {
      found.hits += 1;
    } else {
      groups.push({ key, status: row.status, reason, hits: 1 });
    }
  }
  const failed = groups.reduce((sum, g) => sum + g.hits, 0);
  const sorted = groups.sort((a, b) => a.key.localeCompare(b.key));
  const out: ProposalCandidate[] = [];
  for (const group of sorted) {
    if (group.hits < RUN_MIN_FAILURE) continue;
    out.push({
      source: 'run-health' as const,
      title: `run 健康：${group.status} / finishReason=${group.reason} 反复失败`,
      why:
        `近 ${String(opts.windowDays ?? RUN_DAYS)} 天 ` +
        (truncated
          ? `共 ${String(windowTotal)} 次 run（统计上限 ${String(RUN_MAX_ROWS)} 条，仅最近 ${String(total)} 次参与聚合），`
          : `${String(total)} 次 run 里，`) +
        `${group.status}（finishReason=${group.reason}）出现 ${String(group.hits)} 次，` +
        `占全部失败 run 的 ${percent(group.hits, failed)}（失败 run 共 ${String(failed)} 次）。` +
        '这一类失败是可归类、可修的代码路径；先确认复现条件再动手。',
    });
  }
  return out;
}

interface ToolTally {
  name: string;
  total: number;
  failed: number;
  timeouts: number;
}

/**
 * job ④：工具健康 —— 最近 N 天失败率越线的工具（失败 = failed + timeout + rejected）。
 * 「调用量足够」是硬前件：1 次调用 1 次失败（100%）不足为凭。
 */
export function scanToolHealth(db: Db, opts: SourceScanOpts = {}): ProposalCandidate[] {
  const since = sinceOf(opts, TOOL_DAYS);
  const rows = db.all<{ tool_name: string; status: string }>(
    'SELECT tool_name, status FROM tool_calls WHERE created_at >= ?',
    [since],
  );
  const tally: ToolTally[] = [];
  for (const row of rows) {
    const found = tally.find((t) => t.name === row.tool_name);
    const entry = found ?? { name: row.tool_name, total: 0, failed: 0, timeouts: 0 };
    entry.total += 1;
    if (row.status === 'failed' || row.status === 'timeout' || row.status === 'rejected') entry.failed += 1;
    if (row.status === 'timeout') entry.timeouts += 1;
    if (!found) tally.push(entry);
  }
  const out: ProposalCandidate[] = [];
  for (const entry of tally.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.total < TOOL_MIN_CALLS) continue;
    if (entry.failed / entry.total < TOOL_FAIL_RATE) continue;
    out.push({
      source: 'tool-health' as const,
      title: `工具健康：${entry.name} 失败率偏高`,
      why:
        `近 ${String(opts.windowDays ?? TOOL_DAYS)} 天 ${entry.name} 共 ${String(entry.total)} 次调用，` +
        `失败 ${String(entry.failed)} 次（${percent(entry.failed, entry.total)}，` +
        `其中 timeout ${String(entry.timeouts)} 次）。` +
        '失败率越线说明工具侧有稳定的可修点（参数 / 超时 / 回退），不是偶发。',
    });
  }
  return out;
}

interface DayTotal {
  day: string;
  tokens: number;
}

/**
 * job ⑤：token 消耗趋势 —— 按本地日聚 messages.tokens，最近日越线（>= MIN 且 >= 其余日均 × 倍数）。
 * 至少要有 2 天数据才算得出「日均」；只有一天时不出提案（没有对比就没有趋势）。
 */
export function scanTokenTrend(db: Db, opts: SourceScanOpts = {}): ProposalCandidate[] {
  const since = sinceOf(opts, TOKEN_DAYS);
  const rows = db.all<{ tokens: number; created_at: number }>(
    'SELECT tokens, created_at FROM messages WHERE created_at >= ? ORDER BY created_at ASC',
    [since],
  );
  if (rows.length === 0) return [];
  const days: DayTotal[] = [];
  for (const row of rows) {
    const day = localDayKey(new Date(row.created_at));
    const found = days.find((d) => d.day === day);
    if (found) {
      found.tokens += row.tokens ?? 0;
    } else {
      days.push({ day, tokens: row.tokens ?? 0 });
    }
  }
  if (days.length < 2) return [];
  const sorted = days.sort((a, b) => a.day.localeCompare(b.day));
  // 一趟同时算「峰值日」与「其余日合计」：避开数组下标存取（严格索引访问下下标结果可能是 undefined）。
  let peak: DayTotal | null = null;
  let restSum = 0;
  for (const d of sorted) {
    if (peak === null) {
      peak = d;
    } else if (d.tokens > peak.tokens) {
      restSum += peak.tokens;
      peak = d;
    } else {
      restSum += d.tokens;
    }
  }
  if (peak === null) return [];
  const restCount = sorted.length - 1;
  const restAvg = restCount > 0 ? Math.floor(restSum / restCount) : 0;
  if (peak.tokens < TOKEN_MIN_DAILY) return [];
  if (restAvg > 0 && peak.tokens < restAvg * TOKEN_SPIKE_FACTOR) return [];
  const times = Math.round(peak.tokens / (restAvg > 0 ? restAvg : 1));
  return [
    {
      source: 'token-trend' as const,
      title: 'token 消耗：单日用量出现峰值',
      why:
        `近 ${String(opts.windowDays ?? TOKEN_DAYS)} 天按日消息用量：${peak.day} 达 ` +
        `${String(peak.tokens)} tokens，其余日均 ${String(restAvg)} tokens（峰/均 ${String(times)}×）。` +
        '峰值日值得复盘：是否上下文没有收口、或某轮被反复重试。',
    },
  ];
}
