// chart-option.test.ts —— ECharts option 纯计算判据。
//
// 验证离屏计算的核心口径：
//   · 通过率 = pass / runs，runs=0 置 null（未知，不是 0%）；
//   · echarts 连线在 null 处断线（connectNulls: false）；
//   · RSI 走势按分母分段，分段内单独一条折线，不跨段连线；
//   · 分母断点独立标注。

import { describe, expect, it } from 'vitest';
import {
  buildPassRateOption,
  buildTrendOption,
  formatBucketLabel,
} from '../src/lib/chart-option';
import type { PassRateData, TrendData } from '../src/lib/chart-option';

function bucket(over: Partial<{ t: number; runs: number; pass: number; avgScore: number | null }> = {}): TrendBucket {
  return {
    t: over.t ?? 1_800_000_000_000,
    runs: over.runs ?? 4,
    pass: over.pass ?? 3,
    avgScore: over.avgScore ?? 0.75,
    ...over,
  };
}

type TrendBucket = { t: number; runs: number; pass: number; avgScore: number | null };

function trendData(buckets: TrendBucket[]): TrendData {
  return {
    buckets,
    totals: { runs: 0, pass: 0, fail: 0, avgScore: null },
    window: { bucketMs: 3_600_000, days: 7 },
  };
}

describe('buildTrendOption', () => {
  it('通过率 = pass / runs，token 透传', () => {
    const opt = buildTrendOption(trendData([bucket({ runs: 4, pass: 3 })]), 'light');
    const series = opt as { series: unknown[] };
    const passRate = (series.series[1] as { data: unknown[] }).data;
    expect(passRate[0]).toBe(0.75);
  });

  it('runs=0 的桶 throughRate 置 null，echarts 断线', () => {
    const opt = buildTrendOption(trendData([bucket({ runs: 0, pass: 0, avgScore: null })]), 'light');
    const series = opt as { series: unknown[] };
    const passRate = (series.series[1] as { data: unknown[] }).data;
    expect(passRate[0]).toBeNull();
    expect((series.series[1] as { connectNulls: boolean }).connectNulls).toBe(false);
  });

  it('判决量柱使用左轴，通过率/平均分使用右轴 0~1', () => {
    const opt = buildTrendOption(trendData([bucket()]), 'light');
    const series = opt as { series: unknown[] };
    expect((series.series[0] as { yAxisIndex: number }).yAxisIndex).toBe(0);
    expect((series.series[1] as { yAxisIndex: number }).yAxisIndex).toBe(1);
    expect((series.series[2] as { yAxisIndex: number }).yAxisIndex).toBe(1);
  });
});

describe('formatBucketLabel', () => {
  it('小时桶给 HH:00，天桶给 M/D', () => {
    const d = new Date(2026, 10, 27, 9, 30, 0);
    expect(formatBucketLabel(d.getTime(), 3_600_000)).toBe('09:00');
    expect(formatBucketLabel(d.getTime(), 86_400_000)).toBe('11/27');
  });
});

function point(
  over: Partial<{
    runId: number;
    index: number;
    createdAt: number;
    score: number;
    status: string;
    passed: number | null;
    total: number | null;
  }> = {},
): RsiPassPoint {
  return {
    runId: over.runId ?? 1,
    index: over.index ?? 1,
    createdAt: over.createdAt ?? 1000,
    score: over.score ?? 0.9,
    status: over.status ?? 'pass',
    passed: over.passed ?? null,
    total: over.total ?? null,
    ...over,
  };
}

type RsiPassPoint = {
  runId: number;
  index: number;
  createdAt: number;
  score: number;
  status: string;
  passed: number | null;
  total: number | null;
};

function passRateData(points: RsiPassPoint[]): PassRateData {
  // 相邻同分母归一段，分母不同拆段。
  const segments: RsiPassPoint[][] = [];
  const changes: { atIndex: number; from: number; to: number; ratio: number | null }[] = [];
  for (const p of points) {
    const cur = segments[segments.length - 1];
    if (!cur || cur[0].total !== p.total) {
      if (cur && cur[0].total !== null && p.total !== null) {
        changes.push({ atIndex: points.indexOf(p), from: cur[0].total!, to: p.total!, ratio: null });
      }
      segments.push([p]);
    } else {
      cur.push(p);
    }
  }
  return { points, segments, changes };
}

describe('buildPassRateOption', () => {
  it('每个分母分段单独一条折线，不跨段连线（data 其余位置为 null）', () => {
    const data = passRateData([
      point({ runId: 1, index: 1, score: 0.9, total: 20 }),
      point({ runId: 2, index: 2, score: 0.92, total: 20 }),
      point({ runId: 3, index: 3, score: 0.8, total: 50 }),
    ]);
    const opt = buildPassRateOption(data, 'light');
    const series = opt as { series: unknown[] };
    // 两个分母段 → 两条折线 + 一条分母断点（data 全 null）
    const lineSeries = series.series.filter((s) => (s as { type: string }).type === 'line');
    expect(lineSeries.length).toBe(3);
    const seg1 = lineSeries[0] as { data: unknown[] };
    expect(seg1.data[0]).toBe(0.9);
    expect(seg1.data[1]).toBe(0.92);
    expect(seg1.data[2]).toBeNull(); // 跨段位置置 null，断线
    const seg2 = lineSeries[1] as { data: unknown[] };
    expect(seg2.data[0]).toBeNull();
    expect(seg2.data[1]).toBeNull();
    expect(seg2.data[2]).toBe(0.8);
  });

  it('分母断点独立标注，点按 status 染色', () => {
    const data = passRateData([
      point({ runId: 1, index: 1, score: 0.9, total: 20, status: 'pass' }),
      point({ runId: 2, index: 2, score: 0.8, total: 50, status: 'fail' }),
    ]);
    const opt = buildPassRateOption(data, 'light');
    const series = opt as { series: unknown[] };
    const breakSeries = series.series[2] as { markLine: { data: unknown[] } };
    expect(breakSeries.markLine.data.length).toBe(1);
    expect((breakSeries.markLine.data[0] as { label: { formatter: string } }).label.formatter).toBe('分母 20→50');
    // fail 点染 danger
    const itemStyle = (series.series[1] as { itemStyle: { color: (p: { dataIndex: number }) => string } }).itemStyle;
    expect(itemStyle.color({ dataIndex: 1 })).toBe('#ef4444');
    expect(itemStyle.color({ dataIndex: 0 })).toBe('#4f46e5');
  });
});
