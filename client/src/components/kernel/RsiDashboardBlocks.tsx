// R149-B5：从 RsiDashboardModal.tsx 抽出的状态块（空态 / 错误 / 数据版本提示）。

import { CircleCheckBig, FlaskConical, Info, RefreshCw, ServerOff, TriangleAlert } from 'lucide-react';
import type { RsiEval } from '../../services/api';
import { isStructuredEval } from './rsi-dashboard-helpers';

export function EmptyBlock({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="flex flex-col items-center gap-2 py-12 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-bg-tertiary">
        <FlaskConical size={18} className="text-text-tertiary" />
      </div>
      <p className="text-sm font-medium text-text-primary">{title}</p>
      <p className="max-w-md text-xs leading-relaxed text-text-tertiary">{detail}</p>
    </div>
  );
}

export function ErrorBlock({ error, onRetry }: { error: string; onRetry: () => void }) {
  const offline = error.includes('无法连接后端服务');
  return (
    <div role="alert" className="rounded-md border border-danger bg-danger-subtle px-3 py-3">
      <div className="flex items-start gap-2">
        {offline ? (
          <ServerOff size={15} className="mt-0.5 shrink-0 text-danger" />
        ) : (
          <TriangleAlert size={15} className="mt-0.5 shrink-0 text-danger" />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-danger">
            {offline ? '后端未启动或不可达' : 'RSI 接口请求失败'}
          </p>
          <p className="mt-1 break-words text-xs leading-relaxed text-text-secondary">{error}</p>
          {offline && (
            <p className="mt-1 text-xs leading-relaxed text-text-tertiary">
              在 server/ 下启动后端（默认 127.0.0.1:8080）后点「重试」。
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onRetry}
          className={
            'flex shrink-0 items-center gap-1 rounded border border-danger px-2 py-1 text-xs '
            + 'text-danger transition-colors duration-150 hover:bg-danger hover:text-bg-primary'
          }
        >
          <RefreshCw size={11} /> 重试
        </button>
      </div>
    </div>
  );
}

/** 顶部的数据版本提示：结构化 / 旧格式 / 完全没有 eval 三种口径。 */
export function DataVersionNotice({ evalData }: { evalData: RsiEval | null }) {
  if (!evalData) {
    return (
      <div className="flex items-start gap-1.5 rounded border border-border bg-bg-primary px-3 py-2">
        <Info size={13} className="mt-0.5 shrink-0 text-text-tertiary" />
        <p className="text-[11px] leading-relaxed text-text-tertiary">
          接口没有返回 eval 字段，套件与分母按 task.test_pass_rate 的 detail 文本解析。
        </p>
      </div>
    );
  }

  if (isStructuredEval(evalData)) {
    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded border border-success bg-success-subtle px-3 py-2">
        <CircleCheckBig size={13} className="shrink-0 text-success" />
        <span className="text-xs font-medium text-success">
          结构化数据（source={evalData.source || 'structured'}）
        </span>
        <span className="text-[11px] text-text-secondary">
          第 {evalData.runId} 次判决 · 分母 {evalData.denominator ?? evalData.total ?? '未知'} ·{' '}
          {evalData.suites.length} 个套件
        </span>
        <span className="text-[11px] text-text-tertiary">
          套件清单与分母直接来自接口字段，不依赖文本解析。
        </span>
        <span className="text-[11px] text-text-tertiary">
          评测集指纹 {evalData.evalSetFingerprint ?? '未标注（旧会话）'} · 失败分类{' '}
          {Object.entries(evalData.failureKinds ?? {})
            .filter(([kind]) => kind !== 'passed')
            .map(([kind, count]) => `${kind}:${count}`)
            .join(' / ') || '无'}{' '}
          · 采样 {evalData.samples ?? 1} 次，可靠性{' '}
          {evalData.reliability === 'measured' ? '已测' : '未测（pass^k 不可计算）'}
        </span>
      </div>
    );
  }

  return (
    <div className="rounded border border-warning bg-warning-subtle px-3 py-2">
      <p className="flex items-center gap-1.5 text-xs font-medium text-warning">
        <TriangleAlert size={13} className="shrink-0" />
        旧格式（source={evalData.source || 'detail_only'}）· 结论不完整
      </p>
      <p className="mt-1 text-[11px] leading-relaxed text-text-secondary">
        这批读数没有结构化套件与分母（passed / total / denominator 为 null，suites 为空），
        下方按 detail 文本回退解析。null 表示未知，不按 0 处理；无法还原完整套件清单。
      </p>
    </div>
  );
}