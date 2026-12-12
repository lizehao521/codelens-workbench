// chart-compute.worker.ts —— 图表离屏计算 Worker。
//
// 在 Worker 线程中把「原始判决/趋势数据」转成 ECharts option，主线程只负责渲染，
// 避免大量数据点的聚合与几何映射阻塞 UI 主线程。option 是纯 JSON 对象，由
// lib/chart-option.ts 构造，不依赖 echarts 运行时，可安全在 Worker 中构造。
//
// 协议：
//   postMessage({ id, type: 'trend' | 'passrate', data, theme })
//   postMessage({ id, option })   // 成功
//   postMessage({ id, error })    // 失败

import { buildPassRateOption, buildTrendOption, type TrendData, type PassRateData } from '../lib/chart-option';

type Theme = 'light' | 'dark';

type Message = {
  id: string;
  type: 'trend' | 'passrate';
  data: unknown;
  theme: Theme;
};

type Reply = { id: string; option?: unknown; error?: string };

self.addEventListener('message', (event: MessageEvent<Message>) => {
  const { id, type, data, theme } = event.data;
  try {
    let option: unknown;
    if (type === 'trend') {
      option = buildTrendOption(data as TrendData, theme);
    } else {
      option = buildPassRateOption(data as PassRateData, theme);
    }
    (self as unknown as { postMessage: (m: Reply) => void }).postMessage({ id, option });
  } catch (err) {
    (self as unknown as { postMessage: (m: Reply) => void }).postMessage({
      id,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});
