// EChartPassRate —— RSI task.test_pass_rate 走势图（ECharts 版，计算离线到 Worker）。
//
// 取代 RsiDashboardModal 内的手写 SVG PassRateChart。核心口径保持不变：
//   · 按分母分段，分段内单独一条折线，严格不跨段连线；
//   · 分母断点用竖虚线标注并标出 from→to；
//   · 点按 status 染色（fail → danger，其余 → accent）。
//
// 所有数据→option 转换在 Worker 中完成，主线程仅渲染。

import type { RsiPassSeries } from '../../../lib/rsi-series';
import { EChart } from './EChart';
import { useChartData } from '../../../hooks/useChartData';

const DEFAULT_HEIGHT = 236;

export function EChartPassRate({
  series,
  height = DEFAULT_HEIGHT,
}: {
  series: RsiPassSeries | null;
  height?: number;
}) {
  const { option, loading, error } = useChartData(
    'passrate',
    series ?? null,
    'auto',
  );

  if (!series || series.points.length === 0) {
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
