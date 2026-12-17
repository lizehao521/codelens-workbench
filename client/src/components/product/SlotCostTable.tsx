// SlotCostTable —— C 刀：成本三列（修饰 / 思考 / 执行）。
// 「单槽退化为原单行」的原因：缺省单模型时另外两列恒为空，三列表格比一行 Token
// 更难读；只有槽位真的参与过这次运行，才值得展开列。
// 某列缺失只让该列显示「未调用」，绝不影响其他列渲染（局部缺数据不阻塞整体）。

import type { ReasonerUsageSummary, SlotUsageSummary } from '../../types/orchestration';
import { fmtTokens, formatDuration } from '../../lib/tool-format';

export interface SlotCostTableProps {
  /** 执行模型用量（done 事件的 usage；可能缺省） */
  executor?: { promptTokens: number; completionTokens: number };
  refine?: SlotUsageSummary;
  reasoner?: ReasonerUsageSummary;
}

/** 三列共用的最小形状：执行列没有 calls/durationMs（done 事件只给 token）。 */
interface ColumnUsage {
  promptTokens: number;
  completionTokens: number;
  calls?: number;
  durationMs?: number;
}

function tokenLine(usage: ColumnUsage): string {
  return `${fmtTokens(usage.promptTokens)} 入 / ${fmtTokens(usage.completionTokens)} 出`;
}

function Column({ label, usage, degraded }: { label: string; usage?: ColumnUsage; degraded?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1 text-xs text-text-tertiary">
        {label}
        {degraded && <span className="rounded bg-warning-subtle px-1 text-warning">降级</span>}
      </div>
      <div className="truncate font-mono text-xs text-text-primary">
        {usage ? tokenLine(usage) : '未调用'}
      </div>
      {usage && typeof usage.calls === 'number' && (
        <div className="truncate text-xs text-text-tertiary">
          {usage.calls} 次 · {formatDuration(usage.durationMs ?? 0)}
        </div>
      )}
    </div>
  );
}

export function SlotCostTable({ executor, refine, reasoner }: SlotCostTableProps) {
  // 无槽位且执行用量也缺省：与改造前一致——这一行整个不出现。
  if (!refine && !reasoner && !executor) return null;

  // 未启用任何槽位：保持改造前的单行 Token 展示（缺省零回归的视觉落点）。
  if (!refine && !reasoner) {
    return (
      <div className="flex items-baseline justify-between gap-2 py-0.5">
        <span className="shrink-0 text-xs text-text-tertiary">Token</span>
        <span className="min-w-0 truncate text-right font-mono text-xs text-text-primary">
          {executor ? tokenLine(executor) : '—'}
        </span>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-3 gap-2 py-1" data-testid="slot-cost-table">
      <Column label="修饰" usage={refine} />
      <Column label="思考" usage={reasoner} degraded={reasoner?.degraded} />
      <Column label="执行" usage={executor} />
    </div>
  );
}