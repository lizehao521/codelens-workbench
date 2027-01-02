// R149-B5：从 RsiDashboardModal.tsx 抽出的规则契约清单块（RulesSection）。

import { GitCompare, Info, ListChecks, ShieldCheck } from 'lucide-react';
import type { RsiRulesContract } from '../../services/api';

/**
 * 规则清单：直接消费契约里的 6 条规则，执行顺序按 rules[].order 派生，
 * 不再按编号顺序叙述（R6 实际在 R5 之前执行）。旧后端无 rules 时这里
 * 展示的是逐值相同的兜底契约，不会白屏。
 */
export function RulesSection({ contract }: { contract: RsiRulesContract }) {
  const ordered = [...contract.rules].sort((a, b) => a.order - b.order);
  const orderText = ordered.map((rule) => rule.id).join('→');
  return (
    <section className="rounded-md border border-border bg-bg-primary p-3">
      <div className="flex flex-wrap items-center gap-2">
        <ListChecks size={20} className="shrink-0 text-text-secondary" />
        <h3 className="text-sm font-semibold text-text-primary">规则契约 · {contract.rules.length} 条判据</h3>
        <span className="rounded border border-border px-1.5 py-0.5 text-[11px] text-text-tertiary">
          {contract.version} · {contract.authority}
        </span>
      </div>
      <p className="mt-2 flex flex-wrap items-center gap-1.5 rounded border border-border bg-bg-secondary px-2 py-1.5 text-[11px] leading-relaxed text-text-secondary">
        <Info size={16} className="shrink-0 text-text-tertiary" />
        执行顺序 <span className="font-medium text-text-primary">{orderText}</span>，编号顺序不等于执行顺序
      </p>
      <div className="mt-2 flex flex-col gap-2">
        {ordered.map((rule) => (
          <div key={rule.id} className="rounded border border-border bg-bg-secondary px-2.5 py-2">
            <div className="flex flex-wrap items-center gap-2">
              {rule.kind === 'rejection' ? (
                <ShieldCheck size={16} className="shrink-0 text-text-secondary" />
              ) : (
                <GitCompare size={16} className="shrink-0 text-text-secondary" />
              )}
              <span className="text-xs font-semibold text-text-primary">{rule.id}</span>
              <span className="text-xs text-text-primary">{rule.name}</span>
              <span className="rounded border border-border px-1 py-0.5 text-[10px] text-text-tertiary">
                第 {rule.order} 步
              </span>
              <span className="rounded border border-border px-1 py-0.5 text-[10px] text-text-tertiary">
                {rule.kind === 'rejection' ? '前置拒收' : '严格比较'}
              </span>
            </div>
            <dl className="mt-1.5 grid grid-cols-1 gap-x-3 gap-y-0.5 text-[11px] leading-relaxed sm:grid-cols-2">
              <div className="flex gap-1">
                <dt className="shrink-0 text-text-tertiary">适用条件</dt>
                <dd className="text-text-secondary">{rule.appliesWhen}</dd>
              </div>
              <div className="flex gap-1">
                <dt className="shrink-0 text-text-tertiary">判断标准</dt>
                <dd className="text-text-secondary">{rule.criterion}</dd>
              </div>
              <div className="flex gap-1 sm:col-span-2">
                <dt className="shrink-0 text-text-tertiary">响应要求</dt>
                <dd className="text-text-secondary">{rule.onHit}</dd>
              </div>
            </dl>
          </div>
        ))}
      </div>
    </section>
  );
}