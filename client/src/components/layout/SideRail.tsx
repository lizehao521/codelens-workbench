// 左侧能力导航（≥1024）—— 纸片式竖栏：顶部「工作台 | 治理中心」双轨切换，
// 下方按当前轨道展开对应视图；治理面板快捷入口居中，设置沉底。
// 只负责打开：视图写 workspaceView，能力写 activeModal，实际挂载统一在 CapabilityHost。

import {
  Activity,
  Boxes,
  Gauge,
  History,
  LineChart,
  RotateCcw,
  MessageSquare,
  Settings,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { cn } from '../../lib/cn';
import { useUiStore, type CapabilityModal, type WorkspaceView } from '../../stores/uiStore';

/** 产品线视图：工作台（对话 / 审计台） */
const PRODUCT_VIEWS: Array<{ id: WorkspaceView; label: string; icon: typeof MessageSquare }> = [
  { id: 'chat', label: '对话', icon: MessageSquare },
  { id: 'audit', label: '审计台', icon: History },
];

/** 内核线视图：治理中心（判据 / π / RSI / 迭代等治理面板的归位入口） */
const KERNEL_VIEWS: Array<{ id: WorkspaceView; label: string; icon: typeof ShieldCheck }> = [
  { id: 'governance', label: '治理中心', icon: ShieldCheck },
];

/** 双轨入口：产品线（上）与内核线（下），切换即换轨 */
const TRACKS: Array<{ id: WorkspaceView; label: string; icon: typeof ShieldCheck; kernel: boolean }> = [
  { id: 'chat', label: '工作台', icon: MessageSquare, kernel: false },
  { id: 'governance', label: '治理中心', icon: ShieldCheck, kernel: true },
];

/** 治理面板快捷入口（仍走 CapabilityHost 统一挂弹层，机制不变） */
const CAPABILITIES: Array<{ id: CapabilityModal; label: string; icon: typeof Gauge; hint: string }> = [
  { id: 'judge', label: '判据塔', icon: Gauge, hint: '判决历史、自证状态与经验有效性' },
  { id: 'policy', label: 'π 版本', icon: RotateCcw, hint: '策略版本历史与追加式回滚' },
  { id: 'rsi', label: 'RSI', icon: LineChart, hint: '套件通过率、分母基线与代际曲线' },
  { id: 'rsi-live', label: '自迭代', icon: Activity, hint: '逐轮参数/信号变化与同类检索证据' },
  { id: 'iteration', label: '迭代', icon: ShieldCheck, hint: '逐轮量化判据、去留决策与人工处置' },
  { id: 'sandbox', label: '沙箱', icon: ShieldAlert, hint: '放开沙箱外目录与免审批' },
  { id: 'skills', label: '技能', icon: Boxes, hint: '工具、技能库、MCP 与运行时能力' },
];

function RailButton({
  active,
  label,
  Icon,
  hint,
  onClick,
  wide,
}: {
  active: boolean;
  label: string;
  Icon: typeof MessageSquare;
  hint: string;
  onClick: () => void;
  wide?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-current={active ? 'page' : undefined}
      title={hint}
      className={cn(
        'flex flex-col items-center justify-center gap-1 rounded-xl transition-all duration-200',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
        wide ? 'h-14 w-[60px] text-[11px]' : 'h-12 w-[60px] text-[10px]',
        active
          ? 'bg-accent text-text-on-accent shadow-sm'
          : 'text-text-secondary hover:bg-bg-tertiary hover:text-text-primary',
      )}
    >
      <Icon size={wide ? 18 : 16} strokeWidth={active ? 2.2 : 1.8} />
      <span className="whitespace-nowrap leading-none">{label}</span>
    </button>
  );
}

export function SideRail() {
  const workspaceView = useUiStore((s) => s.workspaceView);
  const setWorkspaceView = useUiStore((s) => s.setWorkspaceView);
  const openCapability = useUiStore((s) => s.openCapability);
  const setSettingsOpen = useUiStore((s) => s.setSettingsOpen);

  // 当前轨道：产品线（chat/audit）或内核线（governance）
  const trackId: WorkspaceView = workspaceView === 'governance' ? 'governance' : 'chat';
  const activeTrack = TRACKS.find((t) => t.id === trackId)!;
  const views = activeTrack.kernel ? KERNEL_VIEWS : PRODUCT_VIEWS;

  return (
    <nav
      aria-label="能力导航"
      className="app-dualtrack app-panel hidden w-[76px] shrink-0 flex-col items-center gap-0.5 py-3 lg:flex"
    >
      {/* 双轨入口切换器：横向双按钮，选中即朱砂实底 */}
      <div
        className="flex w-full flex-col items-center gap-1 px-2"
        role="tablist"
        aria-label="双轨入口"
      >
        {TRACKS.map(({ id, label, icon: Icon }) => {
          const active = trackId === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setWorkspaceView(id)}
              className={cn(
                'flex h-10 w-full flex-col items-center justify-center gap-1 rounded-xl transition-all duration-200',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                active
                  ? 'bg-accent-subtle text-accent'
                  : 'text-text-secondary hover:bg-bg-tertiary hover:text-text-primary',
              )}
            >
              <Icon size={15} strokeWidth={active ? 2.2 : 1.8} />
              <span className="whitespace-nowrap text-[10px] font-medium leading-none">{label}</span>
            </button>
          );
        })}
      </div>

      <div className="my-2 h-px w-8 bg-border" aria-hidden="true" />

      {/* 当前轨道的视图 */}
      {views.map(({ id, label, icon: Icon }) => (
        <RailButton
          key={id}
          active={workspaceView === id}
          label={label}
          Icon={Icon}
          hint={label}
          onClick={() => setWorkspaceView(id)}
          wide
        />
      ))}

      <div className="my-2 flex w-full flex-col items-center gap-2">
        <span className="h-px w-8 bg-border" aria-hidden="true" />
        <span className="app-kicker leading-none text-text-tertiary">治理</span>
      </div>
      <span className="sr-only">治理面板快捷入口</span>

      {CAPABILITIES.map(({ id, label, icon: Icon, hint }) => (
        <RailButton
          key={id}
          active={false}
          label={label}
          Icon={Icon}
          hint={hint}
          onClick={() => openCapability(id)}
        />
      ))}

      <div className="mt-auto" />

      <button
        type="button"
        onClick={() => setSettingsOpen(true)}
        aria-haspopup="dialog"
        title="设置"
        className="flex h-12 w-[60px] flex-col items-center justify-center gap-1 rounded-xl text-text-secondary transition-colors duration-150 hover:bg-bg-tertiary hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <Settings size={18} strokeWidth={1.8} />
        <span className="whitespace-nowrap text-[10px] leading-none">设置</span>
      </button>
    </nav>
  );
}
