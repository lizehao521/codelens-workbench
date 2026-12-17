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
  dispose: () => void;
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
        // 死掉的 worker 不能再接活：置空让下一次 compute 重建，否则新请求会永挂。
        worker?.terminate();
        worker = null;
      };
    }
    return worker;
  };

  return {
    compute: (kind, data, theme): Promise<EChartsCoreOption> => {
      return new Promise((resolve, reject) => {
        const id = String(++nextId);
        const w = getWorker();
        if (!w) {
          reject(new Error('图表 Worker 不可用'));
          return;
        }
        pending.set(nextId, { resolve: resolve as (v: unknown) => void, reject });
        w.postMessage({ id, type: kind, data, theme } as never);
      });
    },
    // FIX: M-18 — 暴露 dispose 供组件卸载时终止 Worker，防止孤儿 Worker 累积。
    dispose: () => {
      if (worker) {
        worker.terminate();
        worker = null;
      }
      pending.clear();
    },
  };
}

export function useChartData(kind: ChartKind, data: JudgeStats | RsiPassSeries | null, theme: string): ChartState {
  const [state, setState] = useState<ChartState>({ option: null, loading: false, error: null });
  const proxyRef = useRef(createWorkerProxy());
  if (!proxyRef.current) proxyRef.current = createWorkerProxy()!;
  const p = proxyRef.current;

  const seqRef = useRef(0);

  const compute = useCallback(async () => {
    const seq = ++seqRef.current;
    const stale = (): boolean => seq !== seqRef.current;
    if (!p || !data) {
      if (!stale()) setState({ option: null, loading: false, error: null });
      return;
    }
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const resolvedTheme = theme === 'auto' ? resolveCurrentTheme() : theme;
      const option = await p.compute(kind, data as never, resolvedTheme);
      if (!stale()) setState({ option: option as unknown as EChartsCoreOption, loading: false, error: null });
    } catch (err) {
      if (!stale()) setState({
        option: null,
        loading: false,
        error: err instanceof Error ? err.message : '图表计算失败',
      });
    }
  }, [p, kind, data, theme]);

  useEffect(() => {
    void compute();
    // 依赖变化/卸载时让在途结果失效，避免旧数据晚到覆盖新图表或卸载后 setState。
    return () => { seqRef.current += 1; };
  }, [compute]);

  // FIX: M-18 — 仅卸载时终止 Worker（依赖变化时复用，不重建）。
  useEffect(() => {
    return () => { proxyRef.current?.dispose(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
