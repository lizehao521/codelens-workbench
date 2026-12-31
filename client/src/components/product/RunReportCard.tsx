/**
 * RunState 汇报卡（R6）。
 *
 * 设计口径：默认「有实质变化才出」——纯问答 / 只读极简不打扰；
 * 服务端只在 hasMaterialChange 时下发（或 RUN_REPORT_EVERY=1 时每轮必报）。
 * 卡片只展示 RunState 里的结构化数字，不重新拼装剧情。
 */

import { Activity, FilePen, ShieldCheck, Wallet } from 'lucide-react';
import { useRunStore } from '../../stores/runStore';
import { cn } from '../../lib/cn';
import { visibleTriggers } from '../../lib/run-report-view';
import type { FailureTrio, RunOutcome } from '../../types';
import { FailureTrioPanel, resolveFailureTrio } from './FailureTrioPanel';

/** A-3：完成 / 预算耗尽 / 收敛 / 中止 / 出错必须使用不同文案与颜色。 */
const OUTCOME_COPY: Record<RunOutcome, { label: string; tone: string }> = {
  completed: { label: '已完成', tone: 'text-success' },
  budget_exhausted: { label: '预算耗尽 · 未完成', tone: 'text-warning' },
  converged: { label: '收敛停止 · 未完成', tone: 'text-accent' },
  max_iterations: { label: '轮次上限 · 未完成', tone: 'text-warning' },
  aborted: { label: '已中止', tone: 'text-text-secondary' },
  error: { label: '出错', tone: 'text-danger' },
  stalled: { label: '受阻停止 · 未完成', tone: 'text-danger' },
};

function fmt(n: number): string {
  // token 统计异常（NaN/Infinity/负数）时不得把非数字字面泄漏到 UI（与 lib fmtTokens 口径一致）。
  if (!Number.isFinite(n) || n < 0) return '0';
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

export function RunReportCard({ onRecover, disabled }: { onRecover?: (trio: FailureTrio) => void; disabled?: boolean } = {}) {
  const report = useRunStore((s) => s.report);
  if (!report) return null;

  const trio = resolveFailureTrio(report);

  const totalTokens = report.promptTokens + report.completionTokens;
  const reviewTokens = report.reviewPromptTokens + report.reviewCompletionTokens;
  const outcome = trio?.code === 'RUN_FALSE_CONVERGED'
    ? { label: '疑似假收敛 · 0 文件改动', tone: 'text-danger' }
    : OUTCOME_COPY[report.outcome] ?? OUTCOME_COPY.error;
  const triggers = visibleTriggers(report.triggers);

  return (
    <div
      className="mx-3 mt-2 shrink-0 rounded-lg border border-border bg-bg-inset px-3 py-2"
      role={trio ? undefined : 'status'}
      aria-live={trio ? undefined : 'polite'}
      data-outcome={report.outcome}
      data-status-code={report.statusCode}
    >
      <div className="flex items-center gap-1.5 text-xs font-medium text-text-primary">
        <Activity size={12} className="text-accent" />
        本轮汇报
        <span className={cn('rounded px-1.5 py-0.5 text-[11px] font-semibold', outcome.tone, 'bg-bg-primary')}>
          {outcome.label}
        </span>
        <span className="font-mono text-[11px] text-text-tertiary">{report.statusCode}</span>
        <span className="ml-auto font-mono text-[11px] text-text-tertiary">{report.runId}</span>
      </div>
      <p className="mt-1 text-xs text-text-secondary">{report.summary}</p>
      {report.reason && (
        <p className="mt-1 rounded bg-bg-primary px-2 py-1 text-[11px] text-text-secondary">
          {report.reason}
        </p>
      )}
      {report.notDone.length > 0 && (
        <div className="mt-1 text-[11px] text-text-tertiary">
          未完成：
          <ul className="ml-4 list-disc">
            {report.notDone.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
        {triggers.map((trigger) => (
          <span
            key={trigger}
            className={cn(
              'rounded px-1.5 py-0.5',
              trigger === '不可逆操作' ? 'bg-danger-subtle text-danger' : 'bg-bg-primary text-text-secondary',
            )}
          >
            {trigger}
          </span>
        ))}
        <span className="ml-auto flex items-center gap-3 text-text-tertiary">
          {report.fileChangeCount > 0 && (
            <span className="flex items-center gap-1">
              <FilePen size={10} />
              {report.fileChangeCount}
            </span>
          )}
          {report.approvalCount > 0 && (
            <span className="flex items-center gap-1">
              <ShieldCheck size={10} />
              {report.approvalCount}
            </span>
          )}
          <span className="flex items-center gap-1">
            <Wallet size={10} />
            {fmt(totalTokens)} tokens
            {reviewTokens > 0 && <span className="text-text-tertiary">（复核 {fmt(reviewTokens)}）</span>}
          </span>
        </span>
      </div>
      {/* 片6：分槽成本（Refine/Reasoner/Execute 各自 token 与调用数；仅启用槽位时出现）。 */}
      {report.slotCost && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 border-t border-border pt-1.5 text-[11px]">
          <span className="text-text-tertiary">分槽成本：</span>
          {report.slotCost.refine && (
            <span className="rounded bg-bg-primary px-1.5 py-0.5">
            修饰 {fmt(report.slotCost.refine.promptTokens + report.slotCost.refine.completionTokens)} tok · {report.slotCost.refine.calls ?? 0} 次
          </span>
          )}
          {report.slotCost.reasoner && (
            <span className="rounded bg-bg-primary px-1.5 py-0.5">
            思考 {fmt(report.slotCost.reasoner.promptTokens + report.slotCost.reasoner.completionTokens)} tok · {report.slotCost.reasoner.calls ?? 0} 次
            {report.slotCost.reasoner.degraded && <span className="text-warning"> · 降级</span>}
          </span>
          )}
          {report.slotCost.execute && (
            <span className="rounded bg-bg-primary px-1.5 py-0.5">
            执行 {fmt(report.slotCost.execute.promptTokens + report.slotCost.execute.completionTokens)} tok
          </span>
          )}
        </div>
      )}
      {/* 片6：槽位降级事实（与触发器「错误/降级」互补的结构化证据）。 */}
      {report.degradedSlots && report.degradedSlots.length > 0 && (
        <div className="mt-1 text-[11px] text-warning">
          槽位降级：{report.degradedSlots.map((d) => `${d.slot}（${d.reason}）`).join('、')}
        </div>
      )}
      {trio && <FailureTrioPanel trio={trio} onRecover={onRecover} disabled={disabled} />}
    </div>
  );
}
