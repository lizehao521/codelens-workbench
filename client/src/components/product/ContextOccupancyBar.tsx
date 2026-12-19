// ContextOccupancyBar —— 上下文占用条（AC-11）：顶部常驻，>75% 琥珀、>88% 警示
// 数据源：runStore.meta（服务端估算）；无 meta 时按本地消息 token 兜底估算。
// BUG-3 修复：有消息的会话不再显示 0 —— 本地兜底按字符数估算。
// CJK 口径对齐（功能真相裁决⑤）：中文不再按 4 字符/token 低估，改用与服务端
// token-estimator.ts 一致的 CJK=1 / 拉丁=4，避免中文会话占用率系统性偏低。

import { useMemo } from 'react';
import { useRunStore } from '../../stores/runStore';
import { useServerSessionStore } from '../../stores/serverSessionStore';
import { estimateTextTokensLocal, fmtTokens, usagePercent } from '../../lib/tool-format';
import { cn } from '../../lib/cn';

const AMBER_THRESHOLD = 75;
const RED_THRESHOLD = 88;

function estimateTokensFromMessages(messages: { content: string; tokens?: number }[]): number {
  return messages.reduce((acc, m) => {
    if (m.tokens && m.tokens > 0) return acc + m.tokens;
    // 无 token 或 token=0 时，按内容字符数估算（CJK-aware，与服务端同口径）
    return acc + estimateTextTokensLocal(m.content ?? '');
  }, 0);
}

export function ContextOccupancyBar() {
  const meta = useRunStore((s) => s.meta);
  const messages = useServerSessionStore((s) => s.messages);

  // 本地兜底：meta 未到（首轮前）时用消息 token 之和；若消息有内容但 token=0，按字符估算
  const localTokens = useMemo(
    () => estimateTokensFromMessages(messages),
    [messages],
  );

  const used = meta?.estimatedPromptTokens ?? localTokens;
  const window = meta?.contextWindow;
  const percent = usagePercent(used, window);

  const tone = percent >= RED_THRESHOLD ? 'danger' : percent >= AMBER_THRESHOLD ? 'warning' : 'normal';
  const barClass =
    tone === 'danger' ? 'bg-danger' : tone === 'warning' ? 'bg-warning' : 'bg-accent';
  const textClass =
    tone === 'danger' ? 'text-danger' : tone === 'warning' ? 'text-warning' : 'text-text-tertiary';

  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-1">
      <span className="shrink-0 text-xs text-text-tertiary">上下文</span>
      <div
        className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-bg-inset"
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="上下文占用"
      >
        <div
          className={cn('h-full rounded-full transition-[width] duration-250', barClass)}
          style={{ width: `${Math.max(percent, used > 0 ? 2 : 0)}%` }}
        />
      </div>
      <span className={cn('shrink-0 font-mono text-xs', textClass)}>
        {fmtTokens(used)}
        {window ? ` / ${fmtTokens(window)}` : ''}（{percent}%）
      </span>
      {tone !== 'normal' && (
        <span className={cn('shrink-0 text-xs', textClass)}>
          {tone === 'danger' ? '接近上限，将触发压缩' : '占用偏高'}
        </span>
      )}
    </div>
  );
}