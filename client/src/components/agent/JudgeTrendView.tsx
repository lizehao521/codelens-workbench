/**
 * JudgeTrendView —— 判据塔趋势（只读）。
 *
 * 回答 insight 回答不了的问题：这一周判决在变好还是变差？
 * 三条读数叠一张图，各有各的「假信号」边界：
 *   · pass 率（线）：null 断线 —— 没有判决的那天不是「0% 通过」；
 *   · 平均分（线）：只对有 score 的行取均值，空桶为 null；
 *   · 判决量（柱）：用柱高暴露「样本量」—— 只有一两次判决的 100% 通过
 *     和一百次判决的 95% 通过不是同一件事，读图的人必须一眼能看出来。
 *
 * 图表渲染已迁移至 EChartTrend（components/ui/data-display），数据→ECharts option
 * 的转换在 Worker 中离屏完成（见 workers/chart-compute.worker.ts）。
 */

import { useState } from 'react';
import { useAsyncData } from '../../hooks/useAsyncData';
import { cn } from '../../lib/cn';
import { compactNumber } from '../../lib/judge-trend';
import {
  getJudgeStats,
  type JudgeStats,
} from '../../services/api';
import { EChartTrend } from '../../components/ui/data-display/EChartTrend';

const WINDOWS = [7, 14, 30] as const;

function pct(n: number | null): string {
  return n === null ? '—' : `${Math.round(n * 100)}%`;
}

function rate(part: number, total: number): number | null {
  return total > 0 ? part / total : null;
}

export function JudgeTrendView() {
  const [days, setDays] = useState<(typeof WINDOWS)[number]>(7);
  const { data, loading, error } = useAsyncData(() => getJudgeStats(days), [days], {
    errorMessage: '加载判决趋势失败',
  });

  return (
    <div className="flex max-h-[52vh] flex-col gap-3 overflow-y-auto pr-1">
      <div className="flex items-center gap-1">
        {WINDOWS.map((w) => (
          <button
            key={w}
            type="button"
            onClick={() => setDays(w)}
            className={cn(
              'rounded px-2 py-0.5 text-[11px]',
              days === w
                ? 'bg-accent-subtle text-accent'
                : 'text-text-tertiary hover:bg-bg-tertiary hover:text-text-secondary',
            )}
          >
            {w} 天
          </button>
        ))}
        <span className="ml-auto text-[10px] text-text-tertiary">
          只读 · 数据来自 judge_runs 快照
        </span>
      </div>

      {loading && <p className="py-6 text-center text-xs text-text-tertiary">加载中…</p>}
      {error && <p className="py-6 text-center text-xs text-danger">{error}</p>}
      {data && <TrendBody stats={data} />}
    </div>
  );
}

function TrendBody({ stats }: { stats: JudgeStats }) {
  const totals = stats.totals;
  const passRate = rate(totals.pass, totals.runs);

  if (totals.runs === 0) {
    return (
      <p className="rounded border border-border bg-bg-inset px-3 py-6 text-center text-xs text-text-tertiary">
        窗口内没有判决记录。跑一次任务后，这里会出现通过率 / 均分 / 判决量三条趋势。
      </p>
    );
  }

  return (
    <>
      <div className="grid grid-cols-4 gap-2">
        <Stat label="判决总数" value={String(totals.runs)} hint={`窗口 ${stats.window.days} 天`} />
        <Stat
          label="通过率"
          value={pct(passRate)}
          tone={passRate !== null && passRate >= 0.8 ? 'success' : passRate !== null && passRate < 0.5 ? 'danger' : undefined}
          hint={`pass ${totals.pass} / fail ${totals.fail} / 不确定 ${totals.inconclusive}`}
        />
        <Stat label="平均分" value={typeof totals.avgScore === 'number' && Number.isFinite(totals.avgScore) ? totals.avgScore.toFixed(2) : '—'} hint="仅规则与深判的有效 score" />
        <Stat
          label="Token 消耗"
          value={compactNumber(totals.promptTokens + totals.completionTokens)}
          hint={`输入 ${compactNumber(totals.promptTokens)} · 输出 ${compactNumber(totals.completionTokens)}`}
        />
      </div>

      {stats.rowsWithoutSnapshot > 0 && (
        <p className="text-[10px] text-warning">
          有 {stats.rowsWithoutSnapshot} 条判决缺少用量快照（旧版本写入或快照损坏），token 合计只覆盖其余行。
        </p>
      )}

      <EChartTrend stats={stats} />
    </>
  );
}

function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint: string;
  tone?: 'success' | 'danger';
}) {
  return (
    <div className="rounded border border-border bg-bg-inset px-2 py-1.5" title={hint}>
      <div className="text-[10px] text-text-tertiary">{label}</div>
      <div
        className={cn(
          'text-sm font-semibold',
          tone === 'success' ? 'text-success' : tone === 'danger' ? 'text-danger' : 'text-text-primary',
        )}
      >
        {value}
      </div>
    </div>
  );
}
