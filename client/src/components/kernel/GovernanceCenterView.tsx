// 治理中心 —— 内核线（RSI 自进化）视图容器：双轨分层下，判据 / π / RSI / 迭代等
// 治理面板从散落弹窗收进本视图的分区。初期为分区容器：点入口仍走 openCapability →
// CapabilityHost 统一挂弹层（挂载机制不变，按双轨分组）。
// 宪法：产品线（工作台）与内核线（治理中心）各归其位，互不喧宾夺主。

import {
  Activity,
  Gauge,
  LineChart,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useUiStore, type CapabilityModal } from '../../stores/uiStore';

interface Section {
  id: CapabilityModal;
  title: string;
  desc: string;
  icon: typeof Gauge;
}

const SECTIONS: Section[] = [
  {
    id: 'judge',
    title: '判据塔',
    desc: '判决历史、自证状态与经验有效性——内核线对每次 run 的量化评审。',
    icon: Gauge,
  },
  {
    id: 'policy',
    title: 'π 版本',
    desc: '策略版本历史与追加式回滚——经验沉淀后的策略注入链。',
    icon: RotateCcw,
  },
  {
    id: 'rsi',
    title: 'RSI 仪表',
    desc: '套件通过率、分母基线与代际曲线——跨代对账的主读数。',
    icon: LineChart,
  },
  {
    id: 'rsi-live',
    title: '自迭代',
    desc: '逐轮参数 / 信号变化与同类检索证据——闭环内每一轮的现场记录。',
    icon: Activity,
  },
  {
    id: 'iteration',
    title: '迭代闸门',
    desc: '逐轮量化判据、去留决策与人工处置——escalate / rollback / retry 的裁决台。',
    icon: ShieldCheck,
  },
  {
    id: 'evolution-product',
    title: '演进产品',
    desc: '产品线与内核线的边界对照——哪些能力属于工作台、哪些属于治理。',
    icon: Sparkles,
  },
];

export function GovernanceCenterView() {
  const openCapability = useUiStore((s) => s.openCapability);

  return (
    <div className="app-view-enter flex min-h-0 flex-1 flex-col overflow-y-auto bg-bg-primary">
      <header className="shrink-0 border-b border-border px-4 py-3">
        <h1 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
          <ShieldCheck size={16} className="text-accent" />
          治理中心
        </h1>
        <p className="mt-1 text-xs leading-relaxed text-text-secondary">
          内核线（RSI 自进化）治理面板归位区：判据 / π 版本 / RSI / 自迭代 / 迭代闸门 / 演进产品。
          产品线（对话与审计）在左侧「工作台」导航，两轨各归其位。
        </p>
      </header>

      <div className="grid flex-1 grid-cols-1 gap-3 p-4 md:grid-cols-2 xl:grid-cols-3">
        {SECTIONS.map(({ id, title, desc, icon: Icon }) => (
          <section
            key={id}
            className="flex flex-col rounded-lg border border-border bg-bg-secondary p-4 transition-colors duration-150 hover:border-accent/40"
          >
            <h2 className="flex items-center gap-2 text-sm font-medium text-text-primary">
              <Icon size={15} className="text-accent" />
              {title}
            </h2>
            <p className="mt-2 flex-1 text-xs leading-relaxed text-text-secondary">{desc}</p>
            <button
              type="button"
              onClick={() => openCapability(id)}
              aria-haspopup="dialog"
              className="mt-3 self-start rounded-md border border-border px-3 py-1.5 text-xs font-medium text-accent transition-colors duration-150 hover:bg-accent-subtle"
            >
              打开
            </button>
          </section>
        ))}
      </div>
    </div>
  );
}
