// ComposerToolbar —— 输入区工具条：任务模式/执行方式/思考深度默认折叠为一行摘要，
// 点击展开完整选择器；选择持久化到 localStorage（刷新/切会话后回显）。
// 只搬运既有选择器与状态，不新增状态源；请求构造不经过这里。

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
  } catch {
    // 存储不可用（隐私模式等）时静默降级，不影响功能。
  }
}

const MODE_LABELS: Record<ExecutionMode, string> = { plan: '按计划', goal: '以目标' };
const THINKING_LABELS: Record<number, string> = { 0: '0·无', 1: '1·少', 2: '2·中', 3: '3·多' };
const TASK_LABELS: Record<string, string> = Object.fromEntries(TASK_MODES.map((m) => [m.value, m.label]));

export interface ComposerToolbarProps {
  taskKind: Task | null;
  onTaskKindChange: (task: Task | null) => void;
  disabled?: boolean;
}

export function ComposerToolbar({ taskKind, onTaskKindChange, disabled }: ComposerToolbarProps) {
  const [expanded, setExpanded] = useState(false);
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

  return (
    <div className="shrink-0 border-t border-border">
      {/* 折叠态：一行摘要条 */}
      <div className="flex items-center gap-1 px-2.5 py-1.5">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          aria-label={expanded ? '收起编排选项' : '展开编排选项'}
          className={cn(
            'flex min-w-0 flex-1 items-center gap-1.5 rounded-md border border-border px-2 py-1 text-left text-[11px] transition-colors duration-150',
            'hover:border-accent hover:bg-accent-subtle',
            expanded && 'border-accent bg-accent-subtle',
          )}
        >
          <SlidersHorizontal size={11} className="shrink-0 text-accent" />
          <span className="min-w-0 flex-1 truncate text-text-secondary">
            任务: {taskLabel} · 执行: {MODE_LABELS[executionMode]} · 思考: {THINKING_LABELS[thinkingLevel] ?? thinkingLevel}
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
          <ExecutionModeSelector disabled={disabled} />
          <ThinkingLevelSelector disabled={disabled} />
        </div>
      )}
    </div>
  );
}