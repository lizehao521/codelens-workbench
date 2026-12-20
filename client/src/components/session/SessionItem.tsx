// 会话项 —— 标题 + 相对时间 + 消息数 + hover 删除(Trash2) + 选中态(accent-subtle 底 + 2px 左标)
// v2.0：数据源为服务端会话（ServerSession）

import { Trash2 } from 'lucide-react';
import type { ServerSession } from '../../types';
import { formatRelativeTime } from '../../lib/format';
import { cn } from '../../lib/cn';

interface SessionItemProps {
  session: ServerSession;
  active: boolean;
  onSelect: () => void;
  onDelete: () => void;
}

/** 片4：摘要文本多行压成单行预览（首行优先）。 */
function summaryPreview(summary: ServerSession['summary']): string | null {
  if (!summary) return null;
  // 蓝方审查 FIX：object 形态的 text 也兜底为字符串（坏数据不得崩渲染）。
  const text = typeof summary === 'string' ? summary : String(summary.text ?? '');
  const firstLine = text.split('\n').map((l) => l.trim()).find((l) => l.length > 0);
  return firstLine ? firstLine.replace(/^[-*•]\s*/, '').slice(0, 60) : null;
}

export function SessionItem({ session, active, onSelect, onDelete }: SessionItemProps) {
  const summaryLine = summaryPreview(session.summary);
  return (
    <li className="relative px-2">
      <div
        className={cn(
          'group relative flex items-center gap-2 rounded-xl pr-1 transition-colors duration-150',
          active ? 'bg-accent-subtle' : 'hover:bg-bg-tertiary',
        )}
      >
        {active && (
          <span className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-accent" aria-hidden="true" />
        )}
        <button
          type="button"
          onClick={onSelect}
          className="min-w-0 flex-1 py-2 pl-3 pr-2 text-left"
          aria-current={active ? 'true' : undefined}
        >
          <span className={cn('block truncate text-sm', active ? 'font-medium text-text-primary' : 'text-text-primary')}>
            {session.title}
          </span>
          {summaryLine && (
            <span className="mt-0.5 block truncate text-[11px] text-text-tertiary">
              📌 {summaryLine}
            </span>
          )}
          <span className="mt-1 block font-mono text-[10px] text-text-tertiary">
            {formatRelativeTime(session.updatedAt)} · {session.messageCount} 条消息
            {session.degraded && ' · 已降级'}
          </span>
        </button>
        <button
          type="button"
          onClick={onDelete}
          title="删除会话"
          aria-label={`删除会话：${session.title}`}
          className={cn(
            'mr-1 inline-flex shrink-0 items-center justify-center rounded-md text-text-tertiary',
            'transition-colors duration-150 hover:bg-danger-subtle hover:text-danger',
            'h-8 w-8 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:h-11 [@media(hover:none)]:w-11 [@media(hover:none)]:opacity-100',
          )}
        >
          <Trash2 size={14} />
        </button>
      </div>
    </li>
  );
}
