// echarts 组件/渲染器注册 —— 集中一次性注册，避免各图表组件重复注册与 tree-shaking 遗漏。
// 仅注册本项目实际使用的图表类型与组件，保持主 bundle 体积可控。
import * as echarts from 'echarts/core';
import {
  GridComponent,
  TooltipComponent,
  LegendComponent,
  DataZoomComponent,
  MarkLineComponent,
  MarkPointComponent,
} from 'echarts/components';
import { LineChart, BarChart, ScatterChart } from 'echarts/charts';
import { CanvasRenderer } from 'echarts/renderers';

export function registerECharts(): void {
  echarts.use([
    GridComponent,
    TooltipComponent,
    LegendComponent,
    DataZoomComponent,
    MarkLineComponent,
    MarkPointComponent,
    LineChart,
    BarChart,
    ScatterChart,
    CanvasRenderer,
  ]);
}
