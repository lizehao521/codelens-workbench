// RightDock「能力」页的新 section —— B 自生工作提案（机会发现 → 待批）。
//
// 交互口径（对应规格「B 前端」）：
//  · 只显示 pending：已批准 / 已拒绝的条目自然消失（rejected 隐藏是设计要求，不是 bug）；
//  · 「生成提案」只是扫描（服务端产 pending），**不会自动执行**；
//  · 「批准」才创建会话并触发 run —— 拿到 sessionId 后走既有会话跳转
//    （loadList + selectSession，与会话侧栏/恢复流程同一条路径）；
//  · 预算超限时服务端返回 429，这里把它的文案原样弹出来（不要吞成「失败」）。
//
// 单独成件的理由：RightDock 已到行数棘轮边缘（≤300），section 逻辑不该塞进去。

import { useState } from 'react';
import { Check, Lightbulb, Sparkles, X } from 'lucide-react';
import { useAsyncData } from '../../hooks/useAsyncData';
import { useServerSessionStore } from '../../stores/serverSessionStore';
import { useUiStore } from '../../stores/uiStore';
import {
  approveProposal,
  generateProposals,
  listProposals,
  rejectProposal,
  type WorkProposal,
} from '../../services/api';
import { formatRelativeTime } from '../../lib/format';

const SOURCE_LABEL: Record<string, string> = {
  'backlog-open': 'backlog',
  'plan-active': '计划',
};

export function WorkProposalsSection() {
  const pushToast = useUiStore((s) => s.pushToast);
  const { data, error, loading, reload } = useAsyncData(
    () => listProposals('pending'),
    [],
    { errorMessage: '加载工作提案失败' },
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);

  const proposals = data?.items ?? [];

  const generate = async (): Promise<void> => {
    setGenerating(true);
    try {
      const result = await generateProposals();
      pushToast({
        message:
          result.created.length > 0
            ? `生成 ${result.created.length} 条待批提案`
            : `没有新提案（已存在 ${result.duplicated} 条）`,
        variant: result.created.length > 0 ? 'success' : 'info',
      });
      reload();
    } catch (err) {
      pushToast({ message: err instanceof Error ? err.message : '生成失败', variant: 'error' });
    } finally {
      setGenerating(false);
    }
  };

  const approve = async (proposal: WorkProposal): Promise<void> => {
    setBusy(proposal.id);
    try {
      const result = await approveProposal(proposal.id);
      pushToast({ message: '已批准，正在打开新会话', variant: 'success' });
      reload();
      // approve 后走既有会话跳转：先刷新列表，再切到新会话。
      const store = useServerSessionStore.getState();
      await store.loadList();
      await store.selectSession(result.sessionId);
    } catch (err) {
      // 预算超限（429）的文案由服务端给出，原样呈现——不要改写成笼统的「操作失败」。
      pushToast({ message: err instanceof Error ? err.message : '批准失败', variant: 'error' });
      reload();
    } finally {
      setBusy(null);
    }
  };

  const reject = async (proposal: WorkProposal): Promise<void> => {
    setBusy(proposal.id);
    try {
      await rejectProposal(proposal.id);
      pushToast({ message: '已拒绝，不再提示该提案', variant: 'info' });
      reload();
    } catch (err) {
      pushToast({ message: err instanceof Error ? err.message : '拒绝失败', variant: 'error' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-label="工作提案">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-xs font-medium text-text-secondary">
          <Lightbulb size={12} />
          工作提案
        </h3>
        <button
          type="button"
          disabled={generating}
          onClick={() => void generate()}
          className="flex items-center gap-1 text-xs text-accent transition-colors hover:text-accent-hover disabled:opacity-50"
        >
          <Sparkles size={12} /> {generating ? '扫描中…' : '生成提案'}
        </button>
      </div>
      {loading && !data ? (
        <p className="text-xs text-text-tertiary">加载中…</p>
      ) : error ? (
        <p className="text-xs text-danger">{error}</p>
      ) : proposals.length === 0 ? (
        <p className="text-xs text-text-tertiary">
          没有待批提案。点「生成提案」扫描 backlog 与进行中的计划。
        </p>
      ) : (
        <ul className="space-y-1">
          {proposals.map((proposal) => (
            <li key={proposal.id} className="rounded border border-border px-2 py-1.5">
              <p className="truncate text-xs text-text-primary" title={proposal.title}>
                {proposal.title}
              </p>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-text-tertiary">
                <span className="rounded bg-bg-inset px-1.5 py-0.5 text-text-secondary">
                  {SOURCE_LABEL[proposal.source] ?? proposal.source}
                </span>
                {formatRelativeTime(proposal.createdAt)}
              </p>
              {proposal.why && (
                <p className="mt-0.5 line-clamp-2 text-xs text-text-secondary" title={proposal.why}>
                  {proposal.why}
                </p>
              )}
              <div className="mt-1 flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={busy === proposal.id}
                  onClick={() => void approve(proposal)}
                  className="flex items-center gap-1 rounded bg-accent px-2 py-0.5 text-xs font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-50"
                >
                  <Check size={11} /> 批准执行
                </button>
                <button
                  type="button"
                  disabled={busy === proposal.id}
                  onClick={() => void reject(proposal)}
                  className="flex items-center gap-1 rounded border border-border px-2 py-0.5 text-xs text-text-secondary transition-colors hover:border-danger hover:text-danger disabled:opacity-50"
                >
                  <X size={11} /> 拒绝
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
