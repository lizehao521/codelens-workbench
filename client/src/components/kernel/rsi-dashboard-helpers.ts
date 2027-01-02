// R149-B5：从 RsiDashboardModal.tsx 抽出的纯格式化/判定辅助（行为零变化）。

import type { RsiEval } from '../../services/api';

export function pct(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const percent = value * 100;
  return `${Number.isInteger(percent) ? percent : percent.toFixed(1)}%`;
}

export function formatDateTime(timestamp: number): string {
  if (!timestamp) return '时间未知';
  return new Date(timestamp).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// 三套枚举域（判据塔 run / RSI 代际 / 单条判据 status）不再共用一个映射函数：
// 旧函数既判断了后端从不产生的幽灵值，又漏掉 inconclusive 与 6 态 RSI 判决。
// 现在按调用点分别走 lib/rsi-rules.ts 的三套分派，互不串用。

export function isStructuredEval(evalData: RsiEval | null): boolean {
  if (!evalData) return false;
  if (evalData.source === 'structured') return true;
  if (evalData.source === 'detail_only') return false;
  // 兼容没有 source 的早期响应：有套件或分母/通过数即视为结构化
  return (
    evalData.suites.length > 0 ||
    evalData.denominator !== null ||
    evalData.total !== null ||
    evalData.passed !== null
  );
}