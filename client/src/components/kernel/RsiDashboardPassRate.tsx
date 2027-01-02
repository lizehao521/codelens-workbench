// R149-B5：从 RsiDashboardModal.tsx 抽出的通过率走势块（PassRateSection / BaselineTable）。

import { EChartPassRate } from '../ui/data-display/EChartPassRate';
import type { RsiPassPoint, RsiPassSeries } from '../../lib/rsi-series';
import { cn } from '../../lib/cn';
import { formatDateTime } from './rsi-dashboard-helpers';

export function PassRateSection({ series }: { series: RsiPassSeries }) {
  const unknownCount = series.points.filter((p) => p.total === null).length;
  return (
    <section className="rounded-md border border-border bg-bg-primary p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-text-primary">task.test_pass_rate 走势</h3>
        <span className="rounded border border-border px-1.5 py-0.5 text-[11px] text-text-tertiary">
          按分母分段
        </span>
        {series.changes.length > 0 && (
          <span className="rounded border border-warning px-1.5 py-0.5 text-[11px] text-warning">
            {series.changes.length} 次基线断点
          </span>
        )}
      </div>

      {series.points.length === 0 ? (
        <p className="mt-3 rounded border border-border bg-bg-secondary px-3 py-6 text-center text-xs leading-relaxed text-text-tertiary">
          判决记录里没有 task.test_pass_rate 读数。该判据只在判据塔跑过代码修复评测时产出；
          仅有普通对话的会话不会有这一项。
        </p>
      ) : (
        <>
          <EChartPassRate series={series} />
          {series.points.length === 1 && (
            <p className="mt-1 rounded border border-warning bg-warning-subtle px-2.5 py-1.5 text-[11px] leading-relaxed text-warning">
              只有 1 条 test_pass_rate 读数：能显示当前点，但不足以判断趋势，也看不出分母是否变化。
              不另造数据，等后续判决累积后会按分母分段绘制。
            </p>
          )}
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-text-tertiary">
            <span className="flex items-center gap-1">
              <span className="inline-block h-0.5 w-4 bg-accent" /> 实线：同分母区间
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-0.5 w-4 border-t border-dashed border-accent" /> 虚线：区间均值
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-3 w-0 border-l border-dashed border-warning" /> 竖线：分母断点
            </span>
          </div>
          {unknownCount > 0 && (
            <p className="mt-1 text-[11px] leading-relaxed text-warning">
              有 {unknownCount} 条读数缺少分母（结构化字段为空且 detail 里没有「X/Y 通过」），
              分母未知，无法判断基线是否一致。
            </p>
          )}
          <BaselineTable changes={series.changes} points={series.points} />
        </>
      )}
    </section>
  );
}

export function BaselineTable({ changes, points }: { changes: RsiPassSeries['changes']; points: RsiPassPoint[] }) {
  if (changes.length === 0) {
    const knownTotals = Array.from(
      new Set(points.map((p) => p.total).filter((total): total is number => total !== null)),
    );
    const unknownCount = points.filter((p) => p.total === null).length;
    return (
      <p className="mt-2 text-[11px] leading-relaxed text-text-tertiary">
        {knownTotals.length > 0
          ? `${points.length} 条读数的分母均为 ${knownTotals.join(' / ')}，未观察到分母变化，因此没有基线断点。`
          : '未观察到分母变化'}
        {unknownCount > 0 ? `（其中 ${unknownCount} 条读数缺少分母，结论不完整）` : ''}
        。
      </p>
    );
  }
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full min-w-[420px] text-left text-xs">
        <thead className="text-text-tertiary">
          <tr className="border-b border-border">
            <th className="py-1 font-normal">断点</th>
            <th className="py-1 font-normal">时间</th>
            <th className="py-1 font-normal">分母变化</th>
            <th className="py-1 font-normal">幅度</th>
          </tr>
        </thead>
        <tbody>
          {changes.map((change) => {
            const point = points[change.atIndex];
            return (
              <tr key={`${change.atIndex}-${change.from}-${change.to}`} className="border-b border-border/60">
                <td className="py-1 text-text-secondary">第 {point?.index ?? '?'} 次判决</td>
                <td className="py-1 text-text-tertiary">{point ? formatDateTime(point.createdAt) : '—'}</td>
                <td className="py-1 text-text-primary">
                  {change.from} → {change.to}
                </td>
                <td className={cn('py-1', change.ratio !== null && change.ratio > 0 ? 'text-warning' : 'text-text-secondary')}>
                  {change.ratio === null
                    ? '—'
                    : `${change.ratio > 0 ? '+' : ''}${(change.ratio * 100).toFixed(0)}%`}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}