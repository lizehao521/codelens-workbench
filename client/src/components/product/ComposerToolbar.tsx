// ComposerToolbar —— 输入区工具条：任务模式/执行方式/思考深度默认折叠为一行摘要，
// 点击展开完整选择器；选择持久化到 localStorage（刷新/切会话后回显）。
// 只搬运既有选择器与状态，不新增状态源；请求构造不经过这里。
// 视口 <768px（md 断点以下）折叠态改为图标按钮 + 下拉菜单；>=768px 保持一行摘要条。

import { useEffect, useState } from 'react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import { cn } from '../../lib/cn';
import { useComposerStore, type ExecutionMode } from '../../stores/composerStore';
import { TASK_MODES } from '../../lib/agent-request';
import type { Task } from '../../types';
import { ExecutionModeSelector } from './ExecutionModeSelector';
import { ThinkingLevelSelector } from './ThinkingLevelSelector';
import { OrchestrationEntry } from './OrchestrationEntry';

const STORAGE_KEY = 'codelens.composer-prefs.v1';

interface Prefs {
  executionMode: ExecutionMode;
  thinkingLevel: number;
}

function loadPrefs(): Prefs | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Prefs>;
    if (
      (parsed.executionMode === 'plan' || parsed.executionMode === 'goal') &&
      typeof parsed.thinkingLevel === 'number' &&
      parsed.thinkingLevel >= 0 &&
      parsed.thinkingLevel <= 3
    ) {
      return parsed as Prefs;
    }
    return null;
  } catch {
    return null;
  }
}

function savePrefs(prefs: Prefs): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch (err) {
    // 存储不可用（隐私模式/配额满）时降级为内存态，不影响当前会话；留痕便于排查。
    console.warn('[composer] 偏好持久化失败（本次会话仅内存生效）:', err instanceof Error ? err.message : err);
  }
}

const MODE_LABELS: Record<ExecutionMode, string> = { plan: '按计划', goal: '以目标' };
const THINKING_LABELS: Record<number, string> = { 0: '0·无', 1: '1·少', 2: '2·中', 3: '3·多' };
const TASK_LABELS: Record<string, string> = Object.fromEntries(TASK_MODES.map((m) => [m.value, m.label]));

type MobileSection = 'task' | 'execution' | 'thinking';

export interface ComposerToolbarProps {
  taskKind: Task | null;
  onTaskKindChange: (task: Task | null) => void;
  disabled?: boolean;
}

export function ComposerToolbar({ taskKind, onTaskKindChange, disabled }: ComposerToolbarProps) {
  const [expanded, setExpanded] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileSection, setMobileSection] = useState<MobileSection | null>(null);
  const executionMode = useComposerStore((s) => s.executionMode);
  const setExecutionMode = useComposerStore((s) => s.setExecutionMode);
  const thinkingLevel = useComposerStore((s) => s.thinkingLevel);
  const setThinkingLevel = useComposerStore((s) => s.setThinkingLevel);

  // 挂载时恢复上次选择（store 默认值仅作兜底）。
  useEffect(() => {
    const prefs = loadPrefs();
    if (!prefs) return;
    if (prefs.executionMode !== executionMode) setExecutionMode(prefs.executionMode);
    if (prefs.thinkingLevel !== thinkingLevel) {
      setThinkingLevel(prefs.thinkingLevel as 0 | 1 | 2 | 3);
    }
    // 只在挂载时恢复一次；后续用户改动由下方 effect 持久化。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 任何选择变化即持久化。
  useEffect(() => {
    savePrefs({ executionMode, thinkingLevel });
  }, [executionMode, thinkingLevel]);

  const taskLabel = taskKind ? (TASK_LABELS[taskKind] ?? '自动') : '自动';
  const executionLabel = MODE_LABELS[executionMode];
  const thinkingLabel = THINKING_LABELS[thinkingLevel] ?? String(thinkingLevel);

  const closeMobile = () => {
    setMobileOpen(false);
    setMobileSection(null);
  };

  // 任务模式按钮组：桌面展开态与移动端菜单共用。
  const taskModeGroup = (
    <div className="flex flex-wrap items-center gap-1">
      <span className="mr-1 text-[11px] text-text-tertiary">任务模式</span>
      <button
        type="button"
        disabled={disabled}
        aria-pressed={taskKind === null}
        onClick={() => onTaskKindChange(null)}
        className={cn(
          'rounded-md border px-2 py-1 text-[11px] transition-colors duration-150',
          taskKind === null
            ? 'border-accent bg-accent-subtle text-accent'
            : 'border-border text-text-secondary hover:border-accent hover:text-accent',
          disabled && 'cursor-not-allowed opacity-50',
        )}
      >
        自动
      </button>
      {TASK_MODES.map((m) => (
        <button
          key={m.value}
          type="button"
          disabled={disabled}
          aria-pressed={taskKind === m.value}
          onClick={() => onTaskKindChange(m.value)}
          className={cn(
            'rounded-md border px-2 py-1 text-[11px] transition-colors duration-150',
            taskKind === m.value
              ? 'border-accent bg-accent-subtle text-accent'
              : 'border-border text-text-secondary hover:border-accent hover:text-accent',
            disabled && 'cursor-not-allowed opacity-50',
          )}
        >
          {m.label}
        </button>
      ))}
    </div>
  );

  const mobileRowClass = (active: boolean) =>
    cn(
      'flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-[11px] transition-colors duration-150',
      active ? 'bg-accent-subtle text-accent' : 'text-text-secondary hover:bg-accent-subtle hover:text-accent',
    );

  return (
    <div className="shrink-0">
      {/* 桌面端（>=768px）：保持现状 —— 一行摘要条 + 点击展开 */}
      <div className="hidden md:block">
        <div className="flex items-center gap-1 px-3 pb-1.5 pt-0.5">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            aria-label={expanded ? '收起编排选项' : '展开编排选项'}
            className={cn(
              'flex min-w-0 flex-1 items-center gap-1.5 rounded-full border border-transparent bg-bg-inset px-3 py-1.5 text-left text-[11px] transition-colors duration-150',
              'hover:bg-accent-subtle',
              expanded && 'bg-accent-subtle text-accent',
            )}
          >
            <SlidersHorizontal size={11} className="shrink-0 text-accent" />
            <span className="min-w-0 flex-1 truncate text-text-secondary">
              任务: {taskLabel} · 执行: {executionLabel} · 思考: {thinkingLabel}
            </span>
            <ChevronDown
              size={12}
              className={cn('shrink-0 text-text-tertiary transition-transform duration-150', expanded && 'rotate-180')}
            />
          </button>
          {!expanded && <OrchestrationEntry compact />}
        </div>

        {/* 展开态：完整选择器 */}
        {expanded && (
          <div className="space-y-1 px-2.5 pb-1.5">
            {taskModeGroup}
            <ExecutionModeSelector disabled={disabled} />
            <ThinkingLevelSelector disabled={disabled} />
          </div>
        )}
      </div>

      {/* 移动端（<768px）：图标按钮 + 下拉菜单 */}
      <div className="relative flex items-center gap-1 px-3 pb-1.5 pt-0.5 md:hidden">
        <button
          type="button"
          onClick={() => (mobileOpen ? closeMobile() : setMobileOpen(true))}
          aria-expanded={mobileOpen}
          aria-label="编排选项"
          className={cn(
            'flex shrink-0 items-center justify-center rounded-md border border-border p-1.5 transition-colors duration-150',
            'hover:border-accent hover:bg-accent-subtle',
            mobileOpen && 'border-accent bg-accent-subtle',
          )}
        >
          <SlidersHorizontal size={13} className="text-accent" />
        </button>
        {!mobileOpen && <OrchestrationEntry compact />}

        {mobileOpen && (
          <>
            {/* 透明遮罩层：点击菜单外部关闭 */}
            <div className="fixed inset-0 z-10" onClick={closeMobile} aria-hidden="true" />
            <div className="absolute left-2.5 top-full z-20 mt-1 w-56 rounded-md border border-border bg-bg-primary p-1 shadow">
              <button
                type="button"
                onClick={() => setMobileSection((s) => (s === 'task' ? null : 'task'))}
                className={mobileRowClass(mobileSection === 'task')}
              >
                <span className="truncate">任务: {taskLabel}</span>
                <ChevronDown
                  size={11}
                  className={cn('shrink-0 transition-transform duration-150', mobileSection === 'task' && 'rotate-180')}
                />
              </button>
              {mobileSection === 'task' && <div className="px-1 pb-1 pt-0.5">{taskModeGroup}</div>}

              <button
                type="button"
                onClick={() => setMobileSection((s) => (s === 'execution' ? null : 'execution'))}
                className={mobileRowClass(mobileSection === 'execution')}
              >
                <span className="truncate">执行: {executionLabel}</span>
                <ChevronDown
                  size={11}
                  className={cn(
                    'shrink-0 transition-transform duration-150',
                    mobileSection === 'execution' && 'rotate-180',
                  )}
                />
              </button>
              {mobileSection === 'execution' && (
                <div className="px-1 pb-1 pt-0.5">
                  <ExecutionModeSelector disabled={disabled} />
                </div>
              )}

              <button
                type="button"
                onClick={() => setMobileSection((s) => (s === 'thinking' ? null : 'thinking'))}
                className={mobileRowClass(mobileSection === 'thinking')}
              >
                <span className="truncate">思考: {thinkingLabel}</span>
                <ChevronDown
                  size={11}
                  className={cn(
                    'shrink-0 transition-transform duration-150',
                    mobileSection === 'thinking' && 'rotate-180',
                  )}
                />
              </button>
              {mobileSection === 'thinking' && (
                <div className="px-1 pb-1 pt-0.5">
                  <ThinkingLevelSelector disabled={disabled} />
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
