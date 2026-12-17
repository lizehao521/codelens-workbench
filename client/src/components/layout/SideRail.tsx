// 左侧能力导航（≥1024）——双轨分层入口：顶部「工作台 | 治理中心」轨道切换器，
// 下方按当前轨道展开对应视图；治理面板快捷入口仍在底部。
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
        'flex flex-col items-center justify-center gap-1 rounded-md transition-all duration-200',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
        wide
          ? 'h-16 w-14 text-[13px]'
          : 'h-14 w-16 text-xs',
        active
          ? 'bg-accent-subtle text-accent app-glow-active'
          : 'text-text-secondary hover:bg-bg-tertiary hover:text-text-primary',
      )}
    >
      <Icon size={wide ? 19 : 20} strokeWidth={active ? 2.2 : 1.9} />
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
      className="app-dualtrack hidden w-[76px] shrink-0 flex-col items-center gap-0.5 border-r border-border app-glass py-2 lg:flex"
    >
      {/* 双轨入口切换器：产品线 / 内核线，滑动光条指示当前轨道 */}
      <div className="app-track-switch mb-1 flex w-full flex-col gap-0.5 rounded-xl p-1" role="tablist" aria-label="双轨入口">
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
                'app-track-btn flex h-12 w-full items-center justify-center gap-1.5 rounded-lg px-2 transition-all duration-300',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                active
                  ? 'app-track-btn-active text-accent'
                  : 'text-text-secondary hover:bg-bg-tertiary hover:text-text-primary',
              )}
            >
              <Icon size={15} strokeWidth={active ? 2.2 : 1.8} />
              <span className="text-[13px] font-medium whitespace-nowrap leading-none">{label}</span>
            </button>
          );
        })}
        {/* 滑动光条：随选中轨道移动（丝滑） */}
        <span
          aria-hidden="true"
          className={cn(
            'app-track-indicator absolute inset-x-1 bottom-1 h-[2px] rounded-full bg-accent',
            'transition-all duration-400 ease-out',
            trackId === 'governance' ? 'bottom-auto top-auto opacity-0' : 'opacity-100',
          )}
        />
      </div>

      <div className="my-1 h-px w-9 bg-border" aria-hidden="true" />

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

      <div className="my-1 h-px w-9 bg-border" aria-hidden="true" />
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
        className="flex h-14 w-16 flex-col items-center justify-center gap-1 rounded-md text-text-secondary transition-colors duration-150 hover:bg-bg-tertiary hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <Settings size={20} strokeWidth={1.9} />
        <span className="whitespace-nowrap text-xs leading-none">设置</span>
      </button>
    </nav>
  );
}
