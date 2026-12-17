/**
 * 思考深度选择器：四档网格单选（0 无 / 1 少 / 2 中 / 3 多）。
 *
 * 视觉语义对齐 ExecutionModeSelector：网格 + accent 描边 + 短说明 + 选中说明行。
 * 交互约束：流式中（disabled/streaming）禁用，点击不改变 store，避免中途改档打架。
 */
import { THINKING_LEVELS } from '../../types/orchestration';
import { useComposerStore } from '../../stores/composerStore';
import { cn } from '../../lib/cn';

export function ThinkingLevelSelector({ disabled }: { disabled?: boolean }) {
  const level = useComposerStore((s) => s.thinkingLevel);
  const setLevel = useComposerStore((s) => s.setThinkingLevel);
  // 选中档的说明行；找不到时回退默认档（1）的说明。
  const active = THINKING_LEVELS.find((l) => l.level === level) ?? THINKING_LEVELS[1]!;

  return (
    <div className="px-1.5 pb-1.5">
      <div className="mb-1 flex items-center gap-2">
        <span className="text-[11px] font-medium text-text-secondary">思考深度</span>
        <span className="text-[10px] text-text-tertiary">
          {disabled ? '流式中不可切换' : '发送前可切换'}
        </span>
      </div>
      <div className="grid grid-cols-4 gap-1" role="radiogroup" aria-label="思考深度">
        {THINKING_LEVELS.map((item) => {
          const checked = level === item.level;
          return (
            <button
              key={item.level}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-disabled={disabled || undefined}
              disabled={disabled}
              onClick={() => setLevel(item.level)}
              className={cn(
                'relative rounded-md border px-1.5 py-1.5 text-center transition-colors duration-150',
                checked
                  ? 'border-accent bg-accent-subtle'
                  : 'border-border hover:border-accent hover:bg-bg-tertiary',
                disabled && 'cursor-not-allowed opacity-50',
              )}
            >
              <span className={cn('block text-xs font-medium', checked ? 'text-accent' : 'text-text-primary')}>
                {item.level} · {item.label}
              </span>
              <span className="mt-0.5 block text-[10px] leading-4 text-text-tertiary">{item.short}</span>
              {item.isDefault && (
                <span className="absolute -top-1.5 right-1 rounded bg-bg-tertiary px-1 text-[9px] leading-4 text-text-tertiary">
                  默认
                </span>
              )}
            </button>
          );
        })}
      </div>
      <p className="mt-1 text-[10px] leading-4 text-text-tertiary" aria-live="polite">
        {active.desc}
      </p>
    </div>
  );
}