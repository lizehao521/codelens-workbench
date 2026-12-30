// 用量对账 section —— 展示 GET /api/v1/sessions/:id/usage 的精确 token 统计与按消息明细。
// 风格对齐 RightDock 的 CheckpointsSection / TracesSection（能力页内嵌 section）。
import { Gauge, RefreshCw } from 'lucide-react';
import { useAsyncData } from '../../hooks/useAsyncData';
import { useServerSessionStore } from '../../stores/serverSessionStore';
import { getSessionUsage, type SessionUsageByMessage } from '../../services/api';

const MAX_DETAIL_ROWS = 8;

/** 脏数据兜底：仅接受有限数值，其余（undefined / NaN / 字符串 / null）按 0。 */
function toNum(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function fmtCount(v: unknown): string {
  return toNum(v).toLocaleString();
}

export function SessionUsageSection({ sessionId }: { sessionId: string | null }) {
  const token = useServerSessionStore((s) => s.deviceToken);
  const { data, error, loading, reload } = useAsyncData(
    () => getSessionUsage(sessionId!, token),
    [sessionId, token],
    { enabled: !!sessionId, errorMessage: '加载用量失败' },
  );

  // 切会话后 useAsyncData 不清空旧 data：仅当响应 sessionId 与当前会话一致才渲染。
  const current = data && data.sessionId === sessionId ? data : null;
  const rows: SessionUsageByMessage[] = Array.isArray(current?.byMessage)
    ? [...(current!.byMessage as SessionUsageByMessage[])].sort((a, b) => toNum(a?.seq) - toNum(b?.seq))
    : [];
  const prompt = toNum(current?.promptTokens);
  const completion = toNum(current?.completionTokens);
  const total = toNum(current?.totalTokens);
  const allZero = !current || (prompt === 0 && completion === 0 && total === 0);

  return (
    <section aria-label="用量对账">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-xs font-medium text-text-secondary">
          <Gauge size={12} />
          用量对账
        </h3>
        <button
          type="button"
          onClick={reload}
          disabled={!sessionId}
          aria-label="刷新用量"
          className="flex items-center gap-1 text-xs text-text-tertiary transition-colors hover:text-accent disabled:opacity-40"
        >
          <RefreshCw size={11} />
          刷新
        </button>
      </div>

      {!sessionId ? (
        <p className="text-xs text-text-tertiary">选择会话后显示 token 用量。</p>
      ) : error && !loading ? (
        <p className="text-xs text-danger">{error}</p>
      ) : loading || !current ? (
        <p className="text-xs text-text-tertiary">加载中…</p>
      ) : allZero ? (
        <p className="text-xs text-text-tertiary">暂无 usage 记录。</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-border bg-bg-primary px-2 py-1.5">
              <p className="text-xs text-text-tertiary">提示 prompt</p>
              <p className="font-mono text-xs font-medium text-text-primary">{fmtCount(prompt)}</p>
            </div>
            <div className="rounded-xl border border-border bg-bg-primary px-2 py-1.5">
              <p className="text-xs text-text-tertiary">补全 completion</p>
              <p className="font-mono text-xs font-medium text-text-primary">{fmtCount(completion)}</p>
            </div>
            <div className="rounded-xl border border-border bg-bg-primary px-2 py-1.5">
              <p className="text-xs text-text-tertiary">合计 total</p>
              <p className="font-mono text-xs font-medium text-accent">{fmtCount(total)}</p>
            </div>
          </div>

          {rows.length === 0 ? (
            <p className="mt-1.5 text-xs text-text-tertiary">暂无按消息明细。</p>
          ) : (
            <>
              <ul className="mt-1.5 space-y-1">
                {rows.slice(0, MAX_DETAIL_ROWS).map((row, idx) => {
                  const r = (row && typeof row === 'object' ? row : {}) as Partial<SessionUsageByMessage>;
                  return (
                    <li
                      key={typeof r.id === 'string' && r.id ? r.id : `row-${idx}`}
                      className="flex items-baseline justify-between gap-2 rounded border border-border px-2 py-1 text-xs"
                    >
                      <span className="min-w-0 truncate text-text-primary">
                        #{fmtCount(r.seq)} · {typeof r.role === 'string' ? r.role : '未知'}
                      </span>
                      <span className="shrink-0 font-mono text-text-tertiary">
                        {fmtCount(r.promptTokens)} / {fmtCount(r.completionTokens)}
                      </span>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-1 text-xs text-text-tertiary">
                共 {rows.length} 条{rows.length > MAX_DETAIL_ROWS ? ` · 仅显示前 ${MAX_DETAIL_ROWS} 条` : ''}
              </p>
            </>
          )}
        </>
      )}
    </section>
  );
}
