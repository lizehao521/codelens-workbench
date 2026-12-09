// useChartData.ts —— 把原始数据经 Worker 离屏计算为 ECharts option。
//
// 使用 Comlink 风格的简单 postMessage 请求/响应，主线程不阻塞。
import { useState, useCallback, useEffect, useRef } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import type { JudgeStats } from '../services/api-judge';
import type { RsiPassSeries } from '../lib/rsi-series';

type ChartKind = 'trend' | 'passrate';

interface ChartState {
  option: EChartsCoreOption | null;
  loading: boolean;
  error: string | null;
}

/** Worker 代理：一次请求一个 option，返回 Promise。 */
function createWorkerProxy(): {
  compute: (kind: ChartKind, data: unknown, theme: string) => Promise<EChartsCoreOption>;
} | null {
  if (typeof Worker === 'undefined' || typeof URL === 'undefined') return null;
  let worker: Worker | null = null;
  let nextId = 0;
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

  const getWorker = (): Worker => {
    if (!worker) {
      worker = new Worker(new URL('../workers/chart-compute.worker.ts', import.meta.url));
      worker.onmessage = (event: MessageEvent<{ id: string; option?: unknown; error?: string }>) => {
        const { id, option, error } = event.data;
        const p = pending.get(Number(id));
        if (!p) return;
        pending.delete(Number(id));
        if (error) p.reject(new Error(error));
        else p.resolve(option);
      };
      worker.onerror = (err: ErrorEvent) => {
        pending.forEach((p) => p.reject(new Error(err.message || 'worker error')));
        pending.clear();
      };
    }
    return worker;
  };

  return {
    compute: (kind, data, theme): Promise<EChartsCoreOption> => {
      return new Promise((resolve, reject) => {
        const id = String(++nextId);
        pending.set(nextId, { resolve: resolve as (v: unknown) => void, reject });
        getWorker().postMessage({ id, type: kind, data, theme } as never);
      });
    },
  };
}

let proxy: ReturnType<typeof createWorkerProxy> | null = null;

export function useChartData(kind: ChartKind, data: JudgeStats | RsiPassSeries | null, theme: string): ChartState {
  const [state, setState] = useState<ChartState>({ option: null, loading: false, error: null });
  const proxyRef = useRef(proxy ?? createWorkerProxy());
  if (!proxyRef.current) proxyRef.current = createWorkerProxy()!;
  const p = proxyRef.current;

  const compute = useCallback(async () => {
    if (!p || !data) {
      setState({ option: null, loading: false, error: null });
      return;
    }
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const resolvedTheme = theme === 'auto' ? resolveCurrentTheme() : theme;
      const option = await p.compute(kind, data as never, resolvedTheme);
      setState({ option: option as unknown as EChartsCoreOption, loading: false, error: null });
    } catch (err) {
      setState({
        option: null,
        loading: false,
        error: err instanceof Error ? err.message : '图表计算失败',
      });
    }
  }, [p, kind, data, theme]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await compute();
      if (!cancelled) setState((s) => ({ ...s, loading: false }));
    })();
    return () => {
      cancelled = true;
    };
  }, [compute]);

  return state;
}

// ── 类型守卫（仅用于类型收窄，不做运算）──

export function isTrendData(v: unknown): v is JudgeStats {
  return (
    v !== null &&
    typeof v === 'object' &&
    'buckets' in v &&
    Array.isArray((v as JudgeStats).buckets)
  );
}

export function isPassRateData(v: unknown): v is RsiPassSeries {
  return (
    v !== null &&
    typeof v === 'object' &&
    'points' in v &&
    Array.isArray((v as RsiPassSeries).points)
  );
}

function resolveCurrentTheme(): 'light' | 'dark' {
  return typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light'
    ? 'light'
    : 'dark';
}
