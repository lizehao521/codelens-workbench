// R149-B5：从 RsiDashboardModal.tsx 抽出的顶部摘要块（SummaryTiles / Tile）。

import type { RsiEval, RsiOverview, RsiRulesContract } from '../../services/api';
import { latestPoint, type RsiPassSeries } from '../../lib/rsi-series';
import { judgeRunPresentation, rsiStatePresentation } from '../../lib/rsi-rules';
import { cn } from '../../lib/cn';
import { isStructuredEval, pct } from './rsi-dashboard-helpers';

type JudgeRun = RsiOverview['judgeRuns'][number];
type RsiRun = RsiOverview['rsiRuns'][number];
type Presentation = ReturnType<typeof rsiStatePresentation>;
type BaselineChange = RsiPassSeries['changes'][number];

export function SummaryTiles({
  data,
  evalData,
  series,
  contract,
}: {
  data: RsiOverview;
  evalData: RsiEval | null;
  series: RsiPassSeries;
  contract: RsiRulesContract;
}) {
  const latest = latestPoint(series.points);
  const latestRun = data.judgeRuns[data.judgeRuns.length - 1];
  const latestRsi = data.rsiRuns[data.rsiRuns.length - 1];
  const lastChange = series.changes[series.changes.length - 1];
  const judgePres = latestRun ? judgeRunPresentation(latestRun.verdict, contract) : null;
  const rsiPres = latestRsi ? rsiStatePresentation(latestRsi.verdict, contract) : null;
  // 优先用顶层 eval 的数值（同一次判决），没有时退回序列末点。
  const structured = isStructuredEval(evalData);
  const score = evalData?.score ?? latest?.score ?? null;
  const passed = structured ? (evalData?.passed ?? null) : (latest?.passed ?? null);
  const total = structured
    ? (evalData?.denominator ?? evalData?.total ?? null)
    : (latest?.total ?? null);

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <PassRateTile score={score} passed={passed} total={total} structured={structured} />
      <JudgeTile latestRun={latestRun} judgePres={judgePres} count={data.judgeRuns.length} />
      <BaselineTile lastChange={lastChange} series={series} />
      <RsiGenerationTile data={data} latestRsi={latestRsi} rsiPres={rsiPres} />
    </div>
  );
}

function PassRateTile({
  score,
  passed,
  total,
  structured,
}: {
  score: number | null;
  passed: number | null;
  total: number | null;
  structured: boolean;
}) {
  return (
    <Tile
      label="最新通过率"
      value={score !== null ? pct(score) : '—'}
      detail={
        score !== null
          ? passed !== null && total !== null
            ? `${passed}/${total} 通过${structured ? '' : '（文本解析）'}`
            : structured
              ? '结构化读数缺少通过数'
              : '读数缺少通过数分母'
          : '尚无 test_pass_rate 读数'
      }
    />
  );
}

function JudgeTile({
  latestRun,
  judgePres,
  count,
}: {
  latestRun: JudgeRun | undefined;
  judgePres: ReturnType<typeof judgeRunPresentation> | null;
  count: number;
}) {
  return (
    <Tile
      label="判据塔判决"
      value={judgePres ? judgePres.label : '—'}
      detail={
        latestRun
          ? `得分 ${pct(latestRun.score)} · 覆盖率 ${pct(latestRun.coverage)} · 共 ${count} 次`
          : '还没有判决记录'
      }
      tone={judgePres ? judgePres.toneClass : undefined}
    />
  );
}

function BaselineTile({
  lastChange,
  series,
}: {
  lastChange: BaselineChange | undefined;
  series: RsiPassSeries;
}) {
  return (
    <Tile
      label="分母基线"
      value={
        lastChange
          ? `${lastChange.from}→${lastChange.to}`
          : series.points.length > 0
            ? series.points.some((p) => p.total === null)
              ? '部分未知'
              : '未变化'
            : '—'
      }
      detail={
        lastChange
          ? `共 ${series.changes.length} 次基线切换${
              lastChange.ratio !== null ? `，最近一次 ${lastChange.ratio > 0 ? '+' : ''}${(lastChange.ratio * 100).toFixed(0)}%` : ''
            }`
          : '同一分母内比较才有效'
      }
    />
  );
}

function RsiGenerationTile({
  data,
  latestRsi,
  rsiPres,
}: {
  data: RsiOverview;
  latestRsi: RsiRun | undefined;
  rsiPres: Presentation | null;
}) {
  return (
    <Tile
      label="RSI 代际"
      value={`${data.rsiRuns.length} 代`}
      detail={
        latestRsi
          ? `最新 g${latestRsi.generation} · ${rsiPres?.label ?? latestRsi.verdict}${
              data.attributions.length > 0 ? ` · ${data.attributions.length} 条归因` : ''
            }`
          : '还没有代际对比记录'
      }
      tone={rsiPres ? rsiPres.toneClass : undefined}
    />
  );
}

function Tile({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: string;
  detail: string;
  tone?: string;
}) {
  return (
    <div className="rounded-md border border-border bg-bg-primary px-2.5 py-2">
      <p className="text-[11px] text-text-tertiary">{label}</p>
      <p className={cn('mt-0.5 truncate text-base font-semibold text-text-primary', tone)}>{value}</p>
      <p className="mt-0.5 break-words text-[11px] leading-relaxed text-text-tertiary">{detail}</p>
    </div>
  );
}
