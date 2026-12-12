// chart-option.ts —— 纯函数：把原始判决/趋势数据转成 ECharts option。
//
// 不依赖 DOM、不依赖 echarts 运行时，只产出纯 JSON 选项对象。
// 可在主线程或 Worker 中调用；由 workers/chart-compute.worker.ts 在离屏线程调用。

export type Theme = 'light' | 'dark';

interface TrendBucket {
  t: number;
  runs: number;
  pass: number;
  avgScore: number | null;
}

interface RsiPassPoint {
  runId: number;
  index: number;
  createdAt: number;
  score: number;
  status: string;
  passed: number | null;
  total: number | null;
}

interface RsiSegmentChange {
  atIndex: number;
  from: number;
  to: number;
  ratio: number | null;
}

export interface TrendData {
  buckets: TrendBucket[];
  totals: { runs: number; pass: number; fail: number; avgScore: number | null };
  window: { bucketMs: number; days: number };
}

export interface PassRateData {
  points: RsiPassPoint[];
  segments: RsiPassPoint[][];
  changes: RsiSegmentChange[];
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatBucketLabel(t: number, bucketMs: number): string {
  const d = new Date(t);
  if (bucketMs < 24 * 3_600_000) {
    return `${pad2(d.getHours())}:00`;
  }
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

/** 把基础色板折叠成 echarts theme（Worker 无 DOM，用内置色板）。 */
export function buildTheme(themeName: Theme): Record<string, unknown> {
  return themeName === 'dark'
    ? {
        backgroundColor: '#0f0f0f',
        textStyle: { color: '#c9ced6', fontSize: 11 },
        grid: { left: 44, right: 16, top: 22, bottom: 30, borderColor: 'transparent' },
        color: ['#6366f1', '#22c55e', '#eab308', '#ef4444'],
      }
    : {
        backgroundColor: '#fafafa',
        textStyle: { color: '#374151', fontSize: 11 },
        grid: { left: 44, right: 16, top: 22, bottom: 30, borderColor: 'transparent' },
        color: ['#4f46e5', '#15803d', '#ca8a04', '#b91c1c'],
      };
}

/** 构造判据塔趋势 option。空桶（runs=0）的 throughRate/avgScore 为 null，echarts 会在 null 处断线。 */
export function buildTrendOption(data: TrendData, theme: Theme): unknown {
  const points = data.buckets;
  const maxRuns = Math.max(1, ...points.map((p) => p.runs));
  const themeOpt = buildTheme(theme);

  const xData = points.map((p) => formatBucketLabel(p.t, data.window.bucketMs));
  const passRateData = points.map((p) => (p.runs > 0 ? p.pass / p.runs : null));
  const avgScoreData = points.map((p) => p.avgScore);
  const runsData = points.map((p) => p.runs);

  return {
    ...themeOpt,
    animation: false,
    tooltip: {
      trigger: 'axis',
      backgroundColor: 'rgba(0, 0, 0, 0.75)',
      borderWidth: 0,
      textStyle: { fontSize: 11 },
      axisPointer: { type: 'cross' },
      extraCssText: 'white-space: pre-wrap;',
    },
    grid: [
      { left: 44, right: 80, top: 22, bottom: 30 },
      { left: 44, right: 80, top: 22, bottom: 30 },
    ],
    xAxis: [
      {
        type: 'category',
        data: xData,
        axisLine: { lineStyle: { color: '#cbd5e1' } },
        axisLabel: { color: '#94a3b8', fontSize: 9 },
        splitLine: { show: false },
      },
    ],
    yAxis: [
      {
        id: 'runs',
        type: 'value',
        min: 0,
        max: maxRuns,
        axisLine: { lineStyle: { color: '#cbd5e1' } },
        axisLabel: { color: '#94a3b8', fontSize: 9 },
        splitLine: { show: false },
        name: '判决量',
        nameLocation: 'end',
        nameTextStyle: { fontSize: 9, color: '#94a3b8' },
      },
      {
        id: 'rate',
        type: 'value',
        min: 0,
        max: 1,
        position: 'right',
        axisLine: { lineStyle: { color: '#cbd5e1' } },
        axisLabel: { formatter: '{value}%', color: '#94a3b8', fontSize: 9 },
        splitLine: { show: true, lineStyle: { color: '#e2e8f0', type: 'dashed' } },
      },
    ],
    series: [
      {
        name: '判决量',
        type: 'bar',
        yAxisIndex: 0,
        itemStyle: { color: '#94a3b8', opacity: 0.45, borderRadius: [2, 2, 0, 0] },
        barWidth: 8,
        data: runsData,
      },
      {
        name: '通过率',
        type: 'line',
        yAxisIndex: 1,
        data: passRateData,
        connectNulls: false,
        showSymbol: true,
        symbolSize: 4,
        itemStyle: { color: '#22c55e', borderWidth: 1, borderColor: '#ffffff' },
        lineStyle: { width: 2, color: '#22c55e' },
      },
      {
        name: '平均分',
        type: 'line',
        yAxisIndex: 1,
        data: avgScoreData,
        connectNulls: false,
        showSymbol: true,
        symbolSize: 4,
        itemStyle: { color: '#eab308', borderWidth: 1, borderColor: '#ffffff' },
        lineStyle: { width: 2, color: '#eab308' },
      },
    ],
  };
}

/** 构造 RSI 通过率 option。按分母分段，分段内单独一条折线，严格不跨段连线。 */
export function buildPassRateOption(data: PassRateData, theme: Theme): unknown {
  const points = data.points;
  const segments = data.segments;
  const changes = data.changes;
  const themeOpt = buildTheme(theme);

  const xData = points.map((p) => `第${p.index}次`);

  const series: unknown[] = [];
  segments.forEach((segment, segIndex) => {
    const indices = segment.map((p) => points.indexOf(p));
    const dataArray: Array<number | null> = points.map(() => null);
    indices.forEach((idx) => {
      dataArray[idx] = points[idx].score;
    });
    const avg = segment.reduce((s, p) => s + p.score, 0) / segment.length;
    series.push({
      name: `段${segIndex + 1}`,
      type: 'line',
      data: dataArray,
      connectNulls: false,
      showSymbol: true,
      symbolSize: 5,
      showInLegend: false,
      hoverAnimation: false,
      itemStyle: {
        color: (params: { dataIndex: number }) => {
          const p = points[params.dataIndex];
          return p.status === 'fail' ? '#ef4444' : '#4f46e5';
        },
        borderWidth: 1.5,
        borderColor: '#ffffff',
      },
      lineStyle: { width: 2.5, color: '#4f46e5' },
      markLine: {
        silent: true,
        lineStyle: { type: 'dashed', width: 1, color: '#4f46e5', opacity: 0.35 },
        data: [{ yAxis: avg, label: { show: false } }],
      },
    });
  });

  const breakLines: unknown[] = [];
  changes.forEach((change) => {
    const p = points[change.atIndex];
    if (!p) return;
    breakLines.push({
      xAxis: `第${p.index}次`,
      label: {
        show: true,
        position: 'top',
        formatter: `分母 ${change.from}→${change.to}`,
        fontSize: 9,
        color: '#ca8a04',
      },
      lineStyle: { type: 'dashed', width: 1, color: '#ca8a04' },
    });
  });

  return {
    ...themeOpt,
    animation: false,
    tooltip: {
      trigger: 'item',
      backgroundColor: 'rgba(0, 0, 0, 0.75)',
      borderWidth: 0,
      textStyle: { fontSize: 11 },
      formatter: (params: { dataIndex: number }) => {
        const point = points[params.dataIndex];
        const bat =
          point.passed !== null && point.total !== null
            ? ` \\n${point.passed}/${point.total} 通过`
            : ' \\n分母未知';
        return `第${point.index}次判决 ·  ${new Date(point.createdAt).toLocaleString()}\n得分 ${Math.round(
          point.score * 100,
        )}%${bat}`;
      },
    },
    xAxis: {
      type: 'category',
      data: xData,
      axisLine: { lineStyle: { color: '#cbd5e1' } },
      axisLabel: { color: '#94a3b8', fontSize: 9 },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      min: 0,
      max: 1,
      axisLine: { lineStyle: { color: '#cbd5e1' } },
      axisLabel: { formatter: '{value}%', color: '#94a3b8', fontSize: 9 },
      splitLine: { show: true, lineStyle: { color: '#e2e8f0', type: 'dashed' } },
    },
    series: [
      ...series,
      {
        name: '分母断点',
        type: 'line',
        data: xData.map(() => null),
        showInLegend: false,
        hoverAnimation: false,
        markLine: {
          silent: true,
          data: breakLines,
          lineStyle: { type: 'dashed', width: 1, color: '#ca8a04' },
        },
      },
    ],
  };
}
