// EChart —— ECharts 基础组件（离屏计算友好、主题自适应、自动重绘）。
//
// 职责边界：只负责 echarts 实例生命周期（init/resize/theme/dispose）与 option 渲染，
// 不负责数据计算。数据→option 的转换在 worker 中完成（见 workers/chart-compute.worker.ts），
// 主线程仅负责把 option 塞进实例，保证主线程不因大量数据点阻塞。

import {
  useEffect,
  useRef,
  useCallback,
  useState,
  type CSSProperties,
} from 'react';
import * as echarts from 'echarts/core';
import type { EChartsCoreOption, ECharts } from 'echarts/core';
import { registerECharts } from '../../../lib/echarts-register';

// 仅注册一次（模块级副作用，随首次导入执行）。
registerECharts();

// 从 design-tokens.css 读取的色板 token，与 echarts 系列/坐标轴/文字色相映射。
const TOKEN_KEYS = [
  '--color-bg-primary',
  '--color-text-primary',
  '--color-text-secondary',
  '--color-text-tertiary',
  '--color-border',
  '--color-accent',
  '--color-success',
  '--color-warning',
  '--color-danger',
] as const;

type TokenKey = (typeof TOKEN_KEYS)[number];

function readToken(key: TokenKey): string {
  return getComputedStyle(document.documentElement)
    .getPropertyValue(key)
    .trim() || 'transparent';
}

/** 把设计 Token 色板折叠成 echarts theme 对象，确保图表色随主题切换。 */
function buildTheme(): Record<string, unknown> {
  const bg = readToken('--color-bg-primary');
  const text = readToken('--color-text-primary');
  const textSecondary = readToken('--color-text-secondary');
  const textTertiary = readToken('--color-text-tertiary');
  const border = readToken('--color-border');
  const accent = readToken('--color-accent');
  const success = readToken('--color-success');
  const warning = readToken('--color-warning');
  const danger = readToken('--color-danger');

  return {
    backgroundColor: bg,
    textStyle: { color: text, fontSize: 11 },
    title: { textStyle: { color: text, fontSize: 13, fontWeight: 600 } },
    tooltip: {
      backgroundColor: 'rgba(0, 0, 0, 0.7)',
      borderColor: border,
      borderWidth: 0,
      textStyle: { color: '#ffffff', fontSize: 11 },
    },
    grid: {
      left: 44,
      right: 16,
      top: 22,
      bottom: 30,
      borderColor: 'transparent',
    },
    xAxis: {
      axisLine: { lineStyle: { color: border } },
      axisLabel: { color: textTertiary, fontSize: 9 },
      splitLine: { show: false },
    },
    yAxis: {
      axisLine: { lineStyle: { color: border } },
      axisLabel: { color: textTertiary, fontSize: 9 },
      splitLine: { show: true, lineStyle: { color: border, type: 'dashed' } },
    },
    legend: {
      textStyle: { color: textSecondary, fontSize: 11 },
      itemGap: 16,
      itemWidth: 14,
      itemHeight: 14,
    },
    dataZoom: {
      handleColor: textTertiary,
      handleSize: '80%',
      textStyle: { color: textTertiary },
      borderColor: 'transparent',
      backgroundColor: 'rgba(0,0,0,0)',
    },
    series: {
      line: {
        smooth: false,
        showSymbol: true,
        symbolSize: 4,
        itemStyle: { borderWidth: 1, borderColor: bg },
        lineStyle: { width: 2 },
      },
      bar: {
        barWidth: 10,
        itemStyle: { borderRadius: [2, 2, 0, 0] },
      },
    },
    color: [accent, success, warning, danger],
  };
}

export interface EChartProps {
  /** echarts 选项（由 worker 或主线程计算好） */
  option: EChartsCoreOption;
  /** 图表容器高度（px），默认随内容撑开 */
  height?: number | string;
  /** 额外样式类名 */
  className?: string;
  /** 根元素内联样式 */
  style?: CSSProperties;
  /** 强制主题：'light' | 'dark'，不传则随 <html data-theme> 自动跟随 */
  theme?: 'light' | 'dark';
  /** 实例就绪回调（返回 echarts 实例） */
  onInstance?: (instance: ECharts) => void;
  /** 是否自动响应窗口/容器尺寸变化 */
  autoResize?: boolean;
}

export function EChart({
  option,
  height = 220,
  className,
  style,
  theme: forcedTheme,
  onInstance,
  autoResize = true,
}: EChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const instanceRef = useRef<ECharts | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(
    forcedTheme ?? resolveCurrentTheme(),
  );

  const setOption = useCallback(() => {
    const el = containerRef.current;
    const inst = instanceRef.current;
    if (!el || !inst || !option) return;
    inst.setOption(option, true);
    if (onInstance) onInstance(inst);
  }, [option, onInstance]);

  // 初始化实例
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const inst = echarts.init(el, undefined, {
      renderer: 'canvas',
      useDirtyRect: true,
    });
    instanceRef.current = inst;
    setOption();
    return () => {
      inst.dispose();
      instanceRef.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // 主题切换（设计 Token 或 forcedTheme 变更）
  useEffect(() => {
    const next = forcedTheme ?? resolveCurrentTheme();
    setTheme(next);
  }, [forcedTheme]);

  useEffect(() => {
    const inst = instanceRef.current;
    if (!inst) return;
    inst.setTheme(buildTheme());
    setOption();
  }, [theme, setOption]);

  // option 变更时重绘
  useEffect(() => {
    setOption();
  }, [option, setOption]);

  // 自动重绘：窗口 resize + 容器尺寸变化（ResizeObserver）
  useEffect(() => {
    if (!autoResize) return;
    const inst = instanceRef.current;
    const el = containerRef.current;
    if (!inst || !el) return;
    const onResize = (): void => inst.resize();
    window.addEventListener('resize', onResize);
    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => inst.resize());
      ro.observe(el);
    }
    return () => {
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
    };
  }, [autoResize, setOption]);

  return (
    <div
      ref={containerRef}
      className={className}
      style={{ height, ...style }}
      data-testid="echart"
    />
  );
}

function resolveCurrentTheme(): 'light' | 'dark' {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

EChart.displayName = 'EChart';

export type { EChartsCoreOption, ECharts };
