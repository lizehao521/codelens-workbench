// R149-B5：从 RsiDashboardModal.tsx 抽出的 RSI 代际对比块（GenerationSection）。

import type { RsiOverview, RsiRulesContract } from '../../services/api';
import { rsiStateAction, rsiStatePresentation, ruleIdFromReason } from '../../lib/rsi-rules';
import { cn } from '../../lib/cn';

type RsiRunRow = RsiOverview['rsiRuns'][number];

export function GenerationSection({ data, contract }: { data: RsiOverview; contract: RsiRulesContract }) {
  const runs = [...data.rsiRuns].sort((a, b) => a.generation - b.generation);
  return (
    <section className="rounded-md border border-border bg-bg-primary p-3">
      <h3 className="text-sm font-semibold text-text-primary">RSI 代际对比</h3>
      {runs.length === 0 ? (
        <p className="mt-2 text-xs text-text-tertiary">
          还没有 RSI 代际记录（policy_rsi_runs 为空）；跑够判决样本后才会生成代际对比。
        </p>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-xs">
            <thead className="text-text-tertiary">
              <tr className="border-b border-border">
                <th className="py-1 font-normal">代际</th>
                <th className="py-1 font-normal">对比</th>
                <th className="py-1 font-normal">判决</th>
                <th className="py-1 font-normal">退出码</th>
                <th className="py-1 font-normal">原因 · 触发规则 / 处置要求</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => (
                <GenerationRow key={run.generation} run={run} contract={contract} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function GenerationReasonItem({
  run,
  reason,
  index,
  contract,
}: {
  run: RsiRunRow;
  reason: string;
  index: number;
  contract: RsiRulesContract;
}) {
  const ruleId = ruleIdFromReason(reason, contract);
  const ruleName = ruleId ? contract.rules.find((rule) => rule.id === ruleId)?.name : null;
  return (
    <li key={`${run.generation}-${index}`} className="text-text-tertiary">
      {ruleId && (
        <span
          className="mr-1 inline-block rounded border border-border bg-bg-secondary px-1 py-0.5 text-[10px] font-medium text-text-secondary"
          title={ruleName ?? ruleId}
        >
          {ruleId}
        </span>
      )}
      <span>{reason}</span>
    </li>
  );
}

function GenerationRow({ run, contract }: { run: RsiRunRow; contract: RsiRulesContract }) {
  const pres = rsiStatePresentation(run.verdict, contract);
  const action = rsiStateAction(run.verdict, contract);
  return (
    <tr key={run.generation} className="border-b border-border/60">
      <td className="py-1 text-text-primary">g{run.generation}</td>
      <td className="py-1 text-text-secondary">
        {run.prevGeneration === null ? '—' : `g${run.prevGeneration} → g${run.generation}`}
      </td>
      <td className={cn('py-1 font-medium', pres.toneClass)}>{pres.label}</td>
      <td className="py-1 text-text-secondary">{run.exitCode ?? '—'}</td>
      <td className="max-w-[300px] py-1 break-words">
        {run.reasons.length > 0 ? (
          <ul className="flex flex-col gap-1">
            {run.reasons.map((reason, index) => (
              <GenerationReasonItem key={`${run.generation}-${index}`} run={run} reason={reason} index={index} contract={contract} />
            ))}
          </ul>
        ) : (
          <span className="text-text-tertiary">—</span>
        )}
        {action && (
          <p className="mt-1 text-[11px] leading-relaxed text-text-tertiary">
            处置：{action}
          </p>
        )}
      </td>
    </tr>
  );
}
