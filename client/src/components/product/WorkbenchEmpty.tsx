// WorkbenchEmpty —— 中栏空态：未配 Key 时 3 步快速上手；已配 Key 时上次会话摘要 + 新建入口；
// 底部建议提示词默认 3 条，「更多建议」可展开另外 3 条。
// 从 AgentWorkbench 拆出，保持单文件行数约束。

import { useState } from 'react';
import { Wrench } from 'lucide-react';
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
    <div className="flex h-full flex-col items-center justify-center gap-5 px-6 py-10">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-accent-subtle">
        <Wrench size={22} className="text-accent" />
      </div>

      {/* 身份卡（外卡）：一句话说清我是谁 */}
      <p className="text-center text-xs text-text-tertiary">
        CodeLens · 本地 Agent 工作台 · BYOK · 工具可见 · 三档审批 · 缺闸即补闸
      </p>

      {/* 未配 Key：3 步快速上手 */}
      {!hasKey && (
        <div className="w-full max-w-md space-y-2">
          <StepCard num={1} title="配置 API Key" desc="到「设置 → Provider」填入你自己的 Key（BYOK，密钥只留本机）" action="去配置" onAction={onOpenSettings} />
          <StepCard num={2} title="选择模型" desc="在「设置 → Provider」选择或自定义模型" />
          <StepCard num={3} title="说第一句话" desc="下方输入框描述任务，Agent 会动手并逐步展示" />
        </div>
      )}

      {/* 已配 Key + 有历史会话：显示上次会话摘要 + 新建入口 */}
      {hasKey && lastSession && (
        <div className="w-full max-w-md space-y-2">
          <button
            type="button"
            onClick={() => selectSession(lastSession.id)}
            className="w-full rounded-md border border-border bg-bg-secondary px-3 py-2.5 text-left transition-colors duration-150 hover:border-accent hover:bg-accent-subtle"
          >
            <p className="text-xs font-medium text-text-primary">继续上次会话</p>
            <p className="mt-0.5 truncate text-xs text-text-secondary">{lastSession.title}</p>
            <p className="mt-0.5 text-xs text-text-tertiary">
              {lastSession.messageCount} 条消息 · {lastSession.model}
            </p>
          </button>
          <p className="text-center text-xs text-text-tertiary">或直接在下方输入框开始新任务</p>
        </div>
      )}

      {/* 已配 Key + 无历史会话：欢迎语 */}
      {hasKey && !lastSession && (
        <div className="w-full max-w-md text-center">
          <p className="text-sm font-medium text-text-primary">一句话交代，Agent 动手；每步可见，风险处你拍板</p>
          <p className="mt-1 text-xs text-text-secondary">
            工具调用、参数与结果都摊在界面上；写文件、执行命令等高风险动作按等级先请示你，密钥只留在本机（BYOK）。
          </p>
        </div>
      )}

      {/* 建议提示词：3 条常显 + 更多建议展开 */}
      <div className="flex w-full max-w-md flex-col gap-1.5">
        {visible.map((text) => (
          <button
            key={text}
            type="button"
            onClick={() => onPick(text)}
            className={cn(
              'rounded-md border border-border px-3 py-2 text-left text-xs text-text-secondary',
              'transition-colors duration-150 hover:border-accent hover:text-accent',
            )}
          >
            {text}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setShowMore((v) => !v)}
          aria-expanded={showMore}
          className="mt-0.5 self-center rounded px-2 py-1 text-xs text-text-tertiary transition-colors duration-150 hover:text-accent"
        >
          {showMore ? '收起建议' : '更多建议'}
        </button>
      </div>
    </div>
  );
}

function StepCard({
  num,
  title,
  desc,
  action,
  onAction,
}: {
  num: number;
  title: string;
  desc: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex items-start gap-2.5 rounded-md border border-border bg-bg-secondary px-3 py-2">
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent-subtle text-xs font-medium text-accent">
        {num}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-text-primary">{title}</p>
        <p className="mt-0.5 text-xs text-text-secondary">{desc}</p>
      </div>
      {action && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="shrink-0 rounded border border-accent px-2 py-0.5 text-xs text-accent transition-colors duration-150 hover:bg-accent hover:text-bg-primary"
        >
          {action}
        </button>
      )}
    </div>
  );
}
