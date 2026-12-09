// EChartTrend —— 判据塔趋势图（ECharts 版，计算离线到 Worker）。
//
// 取代 JudgeTrendView 内的手写 SVG。三条读数：
//   · 判决量（柱，左轴 0~maxRuns）；
//   · 通过率（线，右轴 0~1，空桶 null 断线）；
//   · 平均分（线，右轴 0~1，空桶 null 断线）。
//
// 所有数据→option 转换在 Worker 中完成，主线程仅渲染。

import type { JudgeStats } from '../../../services/api-judge';
import { EChart } from './EChart';
import { useChartData } from '../../../hooks/useChartData';

const DEFAULT_HEIGHT = 200;

export function EChartTrend({ stats, height = DEFAULT_HEIGHT }: { stats: JudgeStats | null; height?: number }) {
  const { option, loading, error } = useChartData(
    'trend',
    stats ?? null,
    'auto',
  );

  if (!stats || stats.totals.runs === 0) {
    return null;
  }

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-text-tertiary">
        加载中…
      </div>
    );
  }
  if (error) {
    return (
      <div className="rounded border border-danger bg-danger-subtle px-3 py-6 text-center text-xs text-danger">
        {error}
      </div>
    );
  }

  return (
    <EChart option={option as Parameters<typeof EChart>[0]['option']} height={height} />
  );
}
