// RSI 判据读数面板 —— 只读展示 /api/rsi/overview 的判据塔判决与 RSI 代际。
// 关键口径：task.test_pass_rate 的分母是固定评测套件的用例数，分母变化即基线断裂，
// 因此曲线按分母分段绘制、断点单独标注，不能跨段连线比较。

import { getRsiOverview } from '../../services/api';
import { useAsyncData } from '../../hooks/useAsyncData';
import { buildPassSeries } from '../../lib/rsi-series';
import { resolveContract } from '../../lib/rsi-rules';
import { Modal } from '../common/Modal';
import { DataVersionNotice, EmptyBlock, ErrorBlock } from './RsiDashboardBlocks';
import { SummaryTiles } from './RsiDashboardSummary';
import { PassRateSection } from './RsiDashboardPassRate';
import { SuiteSection } from './RsiDashboardSuite';
import { GenerationSection } from './RsiDashboardGeneration';
import { RulesSection } from './RsiDashboardRules';

interface RsiDashboardModalProps {
  open: boolean;
  onClose: () => void;
  /** 当前活动会话；为空时面板提示先选择会话 */
  sessionId: string | null;
}

export function RsiDashboardModal({ open, onClose, sessionId }: RsiDashboardModalProps) {
  const { data, error, loading, reload } = useAsyncData(
    () => (sessionId ? getRsiOverview(sessionId) : Promise.reject(new Error('未选择会话'))),
    [sessionId],
    { enabled: open && !!sessionId, errorMessage: '加载 RSI 读数失败' },
  );

  const series = data ? buildPassSeries(data.judgeRuns, data.verdictsByRun) : null;
  // 旧后端不下发 rules 时用逐值相同的兜底契约；整个面板共用同一份契约（AC-08）。
  const contract = resolveContract(data?.rules);

  return (
    <Modal open={open} onClose={onClose} title="RSI 判据读数" maxWidth={880}>
      <div className="flex flex-col gap-4">
        <p className="text-xs leading-relaxed text-text-secondary">
          只读视图：数据来自当前会话的判据塔判决与 RSI 代际。通过率的分母是「固定评测套件用例数」；
          分母扩大时曲线会断开，扩题前后的点不能直接跨基线比较。
        </p>

        {!sessionId ? (
          <EmptyBlock
            title="还没有选中的会话"
            detail="先在左侧选择或新建一个会话，RSI 读数按会话归集。"
          />
        ) : loading ? (
          <p className="py-10 text-center text-sm text-text-secondary">正在读取 RSI 读数…</p>
        ) : error ? (
          <ErrorBlock error={error} onRetry={reload} />
        ) : !data ? (
          <EmptyBlock title="没有可展示的数据" detail="接口返回为空，请稍后重试。" />
        ) : data.judgeRuns.length === 0 && data.rsiRuns.length === 0 ? (
          <EmptyBlock
            title="这个会话还没有判据读数"
            detail="判据塔在该会话跑过判决后，这里会出现套件通过率、分母基线与代际曲线。"
          />
        ) : (
          <>
            <DataVersionNotice evalData={data.eval} />
            <SummaryTiles
              data={data}
              evalData={data.eval}
              series={series ?? buildPassSeries([], {})}
              contract={contract}
            />
            <PassRateSection series={series ?? buildPassSeries([], {})} />
            <SuiteSection
              evalData={data.eval}
              series={series ?? buildPassSeries([], {})}
              contract={contract}
            />
            <GenerationSection data={data} contract={contract} />
            <RulesSection contract={contract} />
          </>
        )}
      </div>
    </Modal>
  );
}