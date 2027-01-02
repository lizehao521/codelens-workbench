// R149-B5：从 RsiDashboardModal.tsx 抽出的评测套件通过情况块（SuiteSection）。

import { Info } from 'lucide-react';
import type { RsiEval, RsiRulesContract } from '../../services/api';
import { latestPoint, type RsiPassPoint, type RsiPassSeries, type RsiSuiteResult } from '../../lib/rsi-series';
import { criterionStatusPresentation } from '../../lib/rsi-rules';
import { cn } from '../../lib/cn';
import { formatDateTime, isStructuredEval, pct } from './rsi-dashboard-helpers';

type ObservedSuites = Map<string, { suite: RsiSuiteResult; index: number }>;

function collectObserved(series: RsiPassSeries, structured: boolean): ObservedSuites {
  // detail 回退：接口只在「未满分」时回传套件明细，这里汇总历史上出现过的未满分套件。
  const observed: ObservedSuites = new Map();
  if (!structured) {
    for (const point of series.points) {
      for (const suite of point.failing) observed.set(suite.id, { suite, index: point.index });
    }
  }
  return observed;
}

export function SuiteSection({
  evalData,
  series,
  contract,
}: {
  evalData: RsiEval | null;
  series: RsiPassSeries;
  contract: RsiRulesContract;
}) {
  const latest = latestPoint(series.points);
  const structured = isStructuredEval(evalData);
  const suites = structured && evalData ? evalData.suites : [];
  const observed = collectObserved(series, structured);

  return (
    <section className="rounded-md border border-border bg-bg-primary p-3">
      <SuiteHeader latest={latest} structured={structured} suiteCount={suites.length} />

      {!latest && !evalData ? (
        <p className="mt-2 text-xs text-text-tertiary">还没有可用的 task.test_pass_rate 读数。</p>
      ) : null}
      {!latest && evalData && !structured ? (
        <p className="mt-2 text-xs text-text-tertiary">
          这批旧格式读数没有可解析的 task.test_pass_rate 序列；detail 里也没有通过数，无法还原套件明细。
        </p>
      ) : null}

      {structured && evalData ? (
        <StructuredSuiteBody evalData={evalData} suites={suites} contract={contract} />
      ) : latest ? (
        <LegacySuiteBody latest={latest} observed={observed} contract={contract} />
      ) : null}

      <SuiteFootnote structured={structured} />
    </section>
  );
}

function SuiteHeader({
  latest,
  structured,
  suiteCount,
}: {
  latest: RsiPassPoint | null;
  structured: boolean;
  suiteCount: number;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <h3 className="text-sm font-semibold text-text-primary">评测套件通过情况</h3>
      {structured ? (
        <span className="rounded border border-success px-1.5 py-0.5 text-[11px] text-success">
          结构化 · {suiteCount} 个套件
        </span>
      ) : (
        <span className="rounded border border-warning px-1.5 py-0.5 text-[11px] text-warning">
          旧格式 · 仅未满分文本
        </span>
      )}
      <span className="text-[11px] text-text-tertiary">
        {latest ? `最近判决：第 ${latest.index} 次 · ${formatDateTime(latest.createdAt)}` : '暂无判决'}
      </span>
    </div>
  );
}

function StructuredSuiteBody({
  evalData,
  suites,
  contract,
}: {
  evalData: RsiEval;
  suites: RsiEval['suites'];
  contract: RsiRulesContract;
}) {
  const passed = evalData.passed;
  const total = evalData.denominator ?? evalData.total;
  const score = evalData.score;
  const statusPres = criterionStatusPresentation(evalData.status ?? '', contract);
  return (
    <>
      <p className="mt-2 text-xs leading-relaxed text-text-secondary">
        聚合结果：
        <span className="ml-1 font-medium text-text-primary">
          {passed !== null && total !== null ? `${passed}/${total} 通过` : '结构化读数缺少通过数'}
        </span>
        <span className="mx-2 text-text-tertiary">·</span>
        得分 <span className="font-medium text-text-primary">{pct(score)}</span>
        <span className="mx-2 text-text-tertiary">·</span>
        判决 <span className={cn('font-medium', statusPres.toneClass)}>{statusPres.label}</span>
        <span className="mx-2 text-text-tertiary">·</span>
        分母 <span className="font-medium text-text-primary">{evalData.denominator ?? '—'}</span>
      </p>

      {suites.length > 0 ? (
        <SuiteDetailTable suites={suites} />
      ) : (
        <p className="mt-2 text-xs text-text-tertiary">
          本次结构化读数没有回传 suites[]，无法列出逐套件明细；不据此推断全部通过。
        </p>
      )}
    </>
  );
}

function SuiteDetailTable({ suites }: { suites: RsiEval['suites'] }) {
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full min-w-[520px] text-left text-xs">
        <thead className="text-text-tertiary">
          <tr className="border-b border-border">
            <th className="py-1 font-normal">套件</th>
            <th className="py-1 font-normal">全部用例</th>
            <th className="py-1 font-normal">公开用例</th>
            <th className="py-1 font-normal">状态</th>
            <th className="py-1 font-normal">错误</th>
          </tr>
        </thead>
        <tbody>
          {suites.map((suite) => (
            <tr key={suite.id} className="border-b border-border/60">
              <td className="py-1 text-text-primary">
                <span className="font-medium">{suite.title || suite.id}</span>
                <span className="ml-1 text-[11px] text-text-tertiary">{suite.id}</span>
              </td>
              <td className="py-1 text-text-secondary">
                {suite.passed}/{suite.total}
              </td>
              <td className="py-1 text-text-tertiary">
                {suite.publicPassed}/{suite.publicTotal}
              </td>
              <td className={cn('py-1 font-medium', suite.ok ? 'text-success' : 'text-warning')}>
                {suite.ok ? '通过' : '未满分'}
              </td>
              <td className="max-w-[220px] py-1 break-words text-text-tertiary">
                {suite.error ?? '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LegacySuiteBody({
  latest,
  observed,
  contract,
}: {
  latest: RsiPassPoint;
  observed: ObservedSuites;
  contract: RsiRulesContract;
}) {
  // 单条判据 status 的 3 态域，与判据塔 run 级 / RSI 代际 6 态分开分派。
  const latestStatusPres = criterionStatusPresentation(latest.status ?? '', contract);
  return (
    <>
      <p className="mt-2 text-xs leading-relaxed text-text-secondary">
        聚合结果（文本解析）：
        <span className="ml-1 font-medium text-text-primary">
          {latest.passed !== null && latest.total !== null
            ? `${latest.passed}/${latest.total} 通过`
            : 'detail 里没有「X/Y 通过」'}
        </span>
        <span className="mx-2 text-text-tertiary">·</span>
        得分 <span className="font-medium text-text-primary">{pct(latest.score)}</span>
        <span className="mx-2 text-text-tertiary">·</span>
        判决 <span className={cn('font-medium', latestStatusPres.toneClass)}>{latestStatusPres.label}</span>
      </p>

      {latest.failing.length > 0 ? (
        <LegacyFailingTable failing={latest.failing} />
      ) : (
        <p className="mt-2 text-xs text-text-tertiary">
          detail 里没有「未满分：」明细，无法判断是全部通过还是信息缺失。
        </p>
      )}

      {observed.size > 0 && <ObservedSuitesList observed={observed} />}
    </>
  );
}

function LegacyFailingTable({ failing }: { failing: RsiPassPoint['failing'] }) {
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full min-w-[360px] text-left text-xs">
        <thead className="text-text-tertiary">
          <tr className="border-b border-border">
            <th className="py-1 font-normal">未满分套件（文本解析）</th>
            <th className="py-1 font-normal">通过</th>
            <th className="py-1 font-normal">错误</th>
          </tr>
        </thead>
        <tbody>
          {failing.map((suite) => (
            <tr key={suite.id} className="border-b border-border/60">
              <td className="py-1 font-medium text-text-primary">{suite.id}</td>
              <td className="py-1 text-text-secondary">
                {suite.passed}/{suite.total}
              </td>
              <td className="py-1 break-words text-text-tertiary">{suite.error ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ObservedSuitesList({ observed }: { observed: ObservedSuites }) {
  return (
    <div className="mt-3">
      <p className="text-[11px] text-text-tertiary">历史出现过的未满分套件（最近一次出现）</p>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {Array.from(observed.entries()).map(([id, item]) => (
          <span
            key={id}
            className="rounded border border-border bg-bg-secondary px-1.5 py-0.5 text-[11px] text-text-secondary"
            title={`最近出现在第 ${item.index} 次判决`}
          >
            {id} · {item.suite.passed}/{item.suite.total}
          </span>
        ))}
      </div>
    </div>
  );
}

function SuiteFootnote({ structured }: { structured: boolean }) {
  return (
    <div className="mt-3 flex items-start gap-1.5 rounded border border-border bg-bg-secondary px-2 py-1.5">
      <Info size={12} className="mt-0.5 shrink-0 text-text-tertiary" />
      <p className="text-[11px] leading-relaxed text-text-tertiary">
        {structured
          ? '套件清单、通过数与分母来自 eval.suites[] 与 eval.passed/total/denominator。'
          : '旧格式（detail_only）没有结构化套件与分母：以下数值由 task.test_pass_rate 的 detail 文本解析，'
            + '完整套件清单无法还原；null/解析失败一律显示为未知，不按 0 处理。'}
      </p>
    </div>
  );
}
