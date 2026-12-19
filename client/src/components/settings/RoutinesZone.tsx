// 设置分区 —— 例行任务（A 主动型）：列表 + 新建表单 + 立即运行 + 删除。
//
// 设计口径：
//  · 表空 = 零行为：什么都不建就不会有任何自动触发（服务端也只认 enabled=1 的到期条目）；
//  · 每日预算读数摆在最上面：routine 是要花钱的，「今天我还能用多少」必须一眼可见；
//  · cron 非法在**提交前**就提示（服务端仍会再判一次，这里不代替它）；
//  · enabled 开关切换立刻 PATCH（没有「保存」按钮，改了就生效）。

import { useState } from 'react';
import { CalendarClock, Play, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useAsyncData } from '../../hooks/useAsyncData';
import { useUiStore } from '../../stores/uiStore';
import {
  createRoutine,
  deleteRoutine,
  getRoutineBudget,
  listRoutines,
  patchRoutine,
  runRoutine,
  type Routine,
} from '../../services/api';
import { CRON_PRESETS, cronError } from '../../lib/cron-validate';
import { formatRelativeTime, formatTokens } from '../../lib/format';
import { cn } from '../../lib/cn';

function formatNextRun(nextRunAt: number | null): string {
  if (!nextRunAt) return '未排程';
  const d = new Date(nextRunAt);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function RoutinesZone() {
  const pushToast = useUiStore((s) => s.pushToast);
  const { data, error, loading, reload } = useAsyncData(() => listRoutines(), [], {
    errorMessage: '加载例行任务失败',
  });
  const budget = useAsyncData(() => getRoutineBudget(), [], { errorMessage: '加载预算失败' });

  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [cron, setCron] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const routines = data?.items ?? [];

  const submit = async (): Promise<void> => {
    const titleText = title.trim();
    const promptText = prompt.trim();
    if (!titleText) {
      setFormError('标题不能为空');
      return;
    }
    if (!promptText) {
      setFormError('提示词不能为空');
      return;
    }
    const cronIssue = cronError(cron);
    if (cronIssue) {
      setFormError(cronIssue);
      return;
    }
    setFormError(null);
    setSaving(true);
    try {
      await createRoutine({ title: titleText, prompt: promptText, cron: cron.trim() });
      setTitle('');
      setPrompt('');
      setCron('');
      pushToast({ message: '例行任务已创建', variant: 'success' });
      reload();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '创建失败');
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (routine: Routine): Promise<void> => {
    setBusyId(routine.id);
    try {
      await patchRoutine(routine.id, { enabled: !routine.enabled });
      reload();
    } catch (err) {
      pushToast({ message: err instanceof Error ? err.message : '切换失败', variant: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const runOnce = async (routine: Routine): Promise<void> => {
    setBusyId(routine.id);
    try {
      const result = await runRoutine(routine.id);
      pushToast({ message: `已触发，会话 ${result.sessionId.slice(0, 8)}…`, variant: 'success' });
      reload();
      budget.reload();
    } catch (err) {
      pushToast({ message: err instanceof Error ? err.message : '触发失败', variant: 'error' });
      reload();
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (routine: Routine): Promise<void> => {
    setBusyId(routine.id);
    try {
      await deleteRoutine(routine.id);
      pushToast({ message: '例行任务已删除', variant: 'info' });
      reload();
    } catch (err) {
      pushToast({ message: err instanceof Error ? err.message : '删除失败', variant: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <section>
        <h3 className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-text-primary">
          <CalendarClock size={14} className="text-text-secondary" />
          例行任务
        </h3>
        <p className="mb-2 text-xs text-text-tertiary">
          到点自动新建一个会话并执行这段提示词。表空或全部关闭时不会有任何自动行为；
          手动「立即运行」也受每日 token 预算约束。
        </p>
        <div className="mb-3 rounded-md border border-border-subtle bg-bg-primary px-2.5 py-1.5 text-xs text-text-secondary">
          {budget.error ? (
            <span className="text-danger">{budget.error}</span>
          ) : budget.data ? (
            <span>
              今日已用 <strong className="text-text-primary">{formatTokens(budget.data.used)}</strong> /{' '}
              {budget.data.limit === 0 ? '不限' : formatTokens(budget.data.limit)} token（{budget.data.day}）
              {budget.data.exhausted && <span className="ml-1 text-danger">已达上限，例行任务会被跳过</span>}
            </span>
          ) : (
            <span className="text-text-tertiary">预算读取中…</span>
          )}
        </div>

        {loading && !data ? (
          <p className="text-xs text-text-tertiary">加载中…</p>
        ) : error ? (
          <p className="text-xs text-danger">{error}</p>
        ) : routines.length === 0 ? (
          <p className="text-xs text-text-tertiary">还没有例行任务。</p>
        ) : (
          <ul className="space-y-1.5">
            {routines.map((routine) => (
              <li key={routine.id} className="rounded-md border border-border bg-bg-primary px-2.5 py-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 truncate text-xs font-medium text-text-primary" title={routine.title}>
                    {routine.title}
                  </span>
                  <code className="shrink-0 rounded bg-bg-inset px-1.5 py-0.5 text-xs text-text-secondary">
                    {routine.cron}
                  </code>
                </div>
                <p className="mt-1 text-xs text-text-tertiary">
                  下次：{formatNextRun(routine.nextRunAt)}
                  {routine.lastRunAt ? ` · 上次：${formatRelativeTime(routine.lastRunAt)}` : ' · 尚未运行'}
                </p>
                {routine.lastSkipReason && (
                  <p className="mt-0.5 text-xs text-warning">上次跳过：{routine.lastSkipReason}</p>
                )}
                <div className="mt-1.5 flex items-center gap-2">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={routine.enabled}
                    aria-label={`${routine.title} 启用开关`}
                    disabled={busyId === routine.id}
                    onClick={() => void toggle(routine)}
                    className={cn(
                      'rounded px-2 py-0.5 text-xs transition-colors duration-150 disabled:opacity-50',
                      routine.enabled
                        ? 'bg-accent-subtle text-accent'
                        : 'border border-border text-text-secondary hover:text-text-primary',
                    )}
                  >
                    {routine.enabled ? '已启用' : '已停用'}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === routine.id}
                    onClick={() => void runOnce(routine)}
                    className="flex items-center gap-1 rounded px-2 py-0.5 text-xs text-text-secondary transition-colors hover:text-accent disabled:opacity-50"
                  >
                    <Play size={11} /> 立即运行
                  </button>
                  <button
                    type="button"
                    disabled={busyId === routine.id}
                    onClick={() => void remove(routine)}
                    className="ml-auto flex items-center gap-1 rounded px-2 py-0.5 text-xs text-text-tertiary transition-colors hover:text-danger disabled:opacity-50"
                  >
                    <Trash2 size={11} /> 删除
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          onClick={reload}
          className="mt-1.5 flex items-center gap-1 text-xs text-text-tertiary transition-colors hover:text-accent"
        >
          <RefreshCw size={11} /> 刷新
        </button>
      </section>

      <section>
        <h3 className="mb-1.5 text-sm font-medium text-text-primary">新建例行任务</h3>
        <div className="space-y-2">
          <input
            aria-label="例行任务标题"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="标题（会作为新会话名）"
            className="w-full rounded-md border border-border bg-bg-primary px-2.5 py-1.5 text-xs text-text-primary placeholder:text-text-tertiary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
          <textarea
            aria-label="例行任务提示词"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="提示词：到点后作为 user message 发出的内容"
            rows={3}
            className="w-full resize-y rounded-md border border-border bg-bg-primary px-2.5 py-1.5 text-xs text-text-primary placeholder:text-text-tertiary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
          <input
            aria-label="cron 表达式"
            value={cron}
            onChange={(e) => setCron(e.target.value)}
            placeholder="cron（5 段：分 时 日 月 周），如 0 9 * * *"
            className="w-full rounded-md border border-border bg-bg-primary px-2.5 py-1.5 font-mono text-xs text-text-primary placeholder:text-text-tertiary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
          <div className="flex flex-wrap gap-1.5">
            {CRON_PRESETS.map((preset) => (
              <button
                key={preset.cron}
                type="button"
                onClick={() => setCron(preset.cron)}
                className="rounded border border-border px-1.5 py-0.5 text-xs text-text-secondary transition-colors hover:border-accent hover:text-accent"
              >
                {preset.label}
              </button>
            ))}
          </div>
          {formError && (
            <p role="alert" className="text-xs text-danger">
              {formError}
            </p>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={() => void submit()}
            className="flex items-center gap-1 rounded-md bg-accent px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-50"
          >
            <Plus size={12} /> {saving ? '创建中…' : '创建'}
          </button>
        </div>
      </section>
    </div>
  );
}
