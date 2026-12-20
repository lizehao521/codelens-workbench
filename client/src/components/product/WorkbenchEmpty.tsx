// WorkbenchEmpty —— 中栏空态（纸刊主视觉）：栏目小标 + 衬线主标题 + 上手清单 + 建议卡片。
// 未配 Key：3 步上手；已配 Key：上次会话摘要 + 新建入口。建议提示词 3 条常显，可展开另外 3 条。
// 从 AgentWorkbench 拆出，保持单文件行数约束。

import { useState } from 'react';
import { ArrowRight, CornerDownLeft } from 'lucide-react';
import { cn } from '../../lib/cn';
import { useServerSessionStore } from '../../stores/serverSessionStore';

const SUGGESTIONS = [
  '用计算工具算 (1234.5*87)/13，并说明每一步',
  '读取 data 目录下的文件列表',
  '生成一个 UUID 并格式化为 JSON',
];

const EXTRA_SUGGESTIONS = [
  '请求 https://example.com 并总结返回内容',
  '对比这两段文本的差异：第一段 / 第二段',
  '把 {"b":2,"a":1} 按键名排序后美化输出',
];

export function WorkbenchEmpty({
  onPick,
  hasKey,
  onOpenSettings,
}: {
  onPick: (text: string) => void;
  hasKey: boolean;
  onOpenSettings: () => void;
}) {
  const sessions = useServerSessionStore((s) => s.sessions);
  const selectSession = useServerSessionStore((s) => s.selectSession);
  const lastSession = sessions.length > 0 ? sessions[0] : null;
  const [showMore, setShowMore] = useState(false);
  const visible = showMore ? [...SUGGESTIONS, ...EXTRA_SUGGESTIONS] : SUGGESTIONS;

  return (
    <div className="flex h-full flex-col items-center overflow-y-auto px-6 py-6">
      <div className="my-auto w-full max-w-[640px]">
        {/* 栏目小标 */}
        <div className="flex items-center gap-3">
          <span className="h-px w-8 bg-accent" aria-hidden="true" />
          <span className="app-kicker text-accent">CodeLens · 本地 Agent 工作台</span>
        </div>

        {/* 衬线主标题 */}
        <h2 className="app-serif mt-4 text-[34px] leading-[1.18] text-text-primary max-sm:text-[28px]">
          把差事说清楚，
          <br />
          剩下的交给它。
        </h2>
        <p className="mt-3 max-w-[540px] text-sm leading-relaxed text-text-secondary">
          工具调用、参数与结果都摊在明面上；写文件、执行命令这类高风险动作按等级先请示你。
          密钥只留在本机（BYOK），三档审批，缺闸即补闸。
        </p>

        {/* 未配 Key：三步上手清单 */}
        {!hasKey && (
          <ol className="mt-6 overflow-hidden rounded-2xl border border-border bg-bg-secondary shadow-sm">
            <li className="flex items-center justify-between border-b border-border bg-bg-tertiary px-4 py-2.5">
              <span className="app-kicker text-text-secondary">三步开始</span>
              <span className="font-mono text-[10px] text-text-tertiary">SETUP · 01 — 03</span>
            </li>
            <StepRow
              num="01"
              title="配置 API Key"
              desc="到「设置 → Provider」填入你自己的 Key（BYOK，密钥只留本机）"
              action="去配置"
              onAction={onOpenSettings}
            />
            <StepRow num="02" title="选择模型" desc="在「设置 → Provider」选择或自定义模型" />
            <StepRow num="03" title="说第一句话" desc="下方输入框描述任务，Agent 会动手并逐步展示" last />
          </ol>
        )}

        {/* 已配 Key + 有历史会话：上次会话摘要 */}
        {hasKey && lastSession && (
          <button
            type="button"
            onClick={() => selectSession(lastSession.id)}
            className="group mt-6 flex w-full items-center gap-3 rounded-2xl border border-border bg-bg-secondary px-4 py-3.5 text-left transition-colors duration-150 hover:border-accent hover:bg-accent-subtle"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border font-mono text-[10px] text-text-tertiary">
              ↺
            </span>
            <span className="min-w-0 flex-1">
              <span className="app-kicker block text-accent">继续上次会话</span>
              <span className="mt-1 block truncate text-sm font-medium text-text-primary">{lastSession.title}</span>
              <span className="mt-0.5 block font-mono text-[10px] text-text-tertiary">
                {lastSession.messageCount} 条消息 · {lastSession.model}
              </span>
            </span>
            <ArrowRight size={16} className="shrink-0 text-text-tertiary transition-transform group-hover:translate-x-0.5 group-hover:text-accent" />
          </button>
        )}

        {/* 已配 Key + 无历史会话：一句话欢迎 */}
        {hasKey && !lastSession && (
          <p className="mt-6 flex items-center gap-2 text-xs text-text-tertiary">
            <CornerDownLeft size={13} className="shrink-0 text-accent" />
            在下方输入框写下一句话，就会开始第一个任务。
          </p>
        )}

        {/* 建议提示词：3 条常显 + 更多展开 */}
        <div className="mt-5">
          <div className="flex items-center gap-3">
            <span className="app-kicker text-text-tertiary">试试这些</span>
            <span className="h-px flex-1 bg-border-subtle" aria-hidden="true" />
          </div>
          <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
            {visible.map((text, i) => (
              <button
                key={text}
                type="button"
                onClick={() => onPick(text)}
                className={cn(
                  'group flex items-start gap-2.5 rounded-xl border border-border bg-bg-secondary px-3 py-2.5 text-left text-xs text-text-secondary',
                  'transition-all duration-150 hover:border-accent hover:bg-accent-subtle hover:text-text-primary',
                )}
              >
                <span className="font-mono text-[10px] leading-5 text-text-tertiary group-hover:text-accent">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <span className="leading-5">{text}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setShowMore((v) => !v)}
            aria-expanded={showMore}
            className="mx-auto mt-2 block rounded-lg px-3 py-1 text-xs text-text-tertiary transition-colors duration-150 hover:bg-bg-tertiary hover:text-accent"
          >
            {showMore ? '收起建议' : '更多建议'}
          </button>
        </div>
      </div>
    </div>
  );
}

function StepRow({
  num,
  title,
  desc,
  action,
  onAction,
  last,
}: {
  num: string;
  title: string;
  desc: string;
  action?: string;
  onAction?: () => void;
  last?: boolean;
}) {
  return (
    <li className={cn('flex items-start gap-3 px-4 py-2.5', !last && 'border-b border-border-subtle')}>
      <span className="app-serif w-7 shrink-0 pt-0.5 text-lg leading-none text-accent">{num}</span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-text-primary">{title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">{desc}</p>
      </div>
      {action && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="shrink-0 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-text-on-accent transition-colors duration-150 hover:bg-accent-hover"
        >
          {action}
        </button>
      )}
    </li>
  );
}
