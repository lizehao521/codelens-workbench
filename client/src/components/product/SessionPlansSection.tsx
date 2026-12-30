// 计划面板 section —— 会话维度的可编辑计划：列表 / 详情 / 新建 / 编辑 / 状态流转。
// 状态流转合法性以服务端为准（非法流转 409 PLAN_INVALID_TRANSITION，文案原样弹出）。
import { useEffect, useRef, useState } from 'react';
import { ClipboardList, RefreshCw } from 'lucide-react';
import { useAsyncData } from '../../hooks/useAsyncData';
import { useServerSessionStore } from '../../stores/serverSessionStore';
import { useUiStore } from '../../stores/uiStore';
import { formatRelativeTime } from '../../lib/format';
import {
  createSessionPlan, getPlan, listSessionPlans, replacePlan, updatePlanStatus,
  type PlanStatus, type PlanStep, type PlanView,
} from '../../services/api';

const STATUS_LABEL: Record<PlanStatus, string> = {
  draft: '草稿', approved: '已批准', running: '执行中', done: '已完成', cancelled: '已取消',
};
/** [status→合法流转动作]：与 server PlanService.TRANSITIONS 对齐；done/cancelled 无动作。 */
const NEXT_ACTIONS: Record<PlanStatus, Array<{ status: PlanStatus; label: string }>> = {
  draft: [{ status: 'approved', label: '批准' }, { status: 'cancelled', label: '取消计划' }],
  approved: [{ status: 'running', label: '开始执行' }, { status: 'draft', label: '退回草稿' }, { status: 'cancelled', label: '取消计划' }],
  running: [{ status: 'done', label: '标记完成' }, { status: 'cancelled', label: '取消计划' }],
  done: [],
  cancelled: [],
};
const MAX_TITLE = 200;
const MAX_STEPS = 50;
const MAX_STEP_TITLE = 500;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';

/** 脏数据兜底：steps 非数组按空数组；条目非对象丢弃，title/detail 容错。 */
function cleanSteps(v: unknown): PlanStep[] {
  if (!Array.isArray(v)) return [];
  return v.filter(isObj).map((s) => ({
    title: typeof s.title === 'string' ? s.title : '',
    ...(typeof s.detail === 'string' && s.detail ? { detail: s.detail } : {}),
  }));
}

/** 列表数据一致性校验：sessionId 不匹配返回空（切会话后旧响应不得渲染）。 */
function cleanPlans(data: { sessionId: string; plans: PlanView[] } | null, sessionId: string | null): PlanView[] {
  if (!data || data.sessionId !== sessionId || !Array.isArray(data.plans)) return [];
  return data.plans.filter(isObj).map((p) => ({
    ...p,
    title: typeof p.title === 'string' ? p.title : '',
    steps: cleanSteps(p.steps),
  }));
}

/** 前端表单校验（与服务端上限一致：标题 ≤200、步骤 1..50、步骤标题 ≤500）。 */
function validateForm(title: string, raw: string): { title: string; titles: string[] } | string {
  const t = title.trim();
  if (t.length > MAX_TITLE) return `计划标题不能超过 ${MAX_TITLE} 字符`;
  const titles = raw.split('\n').map((line) => line.trim()).filter((line) => line.length > 0);
  if (titles.length === 0) return '请至少填写一个步骤';
  if (titles.length > MAX_STEPS) return `步骤不能超过 ${MAX_STEPS} 个`;
  if (titles.some((x) => x.length > MAX_STEP_TITLE)) return `步骤标题不能超过 ${MAX_STEP_TITLE} 字符`;
  return { title: t, titles };
}

const BTN = 'rounded border border-border px-2 py-0.5 text-xs text-text-secondary transition-colors hover:border-accent hover:text-accent disabled:opacity-40';
const INPUT = 'w-full rounded-lg border border-border bg-bg-primary px-2 py-1 text-xs text-text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent';

export function SessionPlansSection({ sessionId }: { sessionId: string | null }) {
  const token = useServerSessionStore((s) => s.deviceToken);
  const pushToast = useUiStore((s) => s.pushToast);
  const { data, error, loading, reload } = useAsyncData(
    () => listSessionPlans(sessionId!, token),
    [sessionId, token],
    { enabled: !!sessionId, errorMessage: '加载计划失败' },
  );

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<PlanView | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editRaw, setEditRaw] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [formTitle, setFormTitle] = useState('');
  const [formRaw, setFormRaw] = useState('');
  const [creating, setCreating] = useState(false);
  const detailSeq = useRef(0);
  // 切会话：清空详情/编辑/新建表单状态并作废在途详情请求，避免跨会话串状态。
  useEffect(() => {
    detailSeq.current += 1;
    setExpandedId(null); setDetail(null); setDetailLoading(false); setEditing(false);
    setEditTitle(''); setEditRaw(''); setBusyId(null);
    setShowForm(false); setFormTitle(''); setFormRaw('');
  }, [sessionId]);

  const fail = (err: unknown, fallback: string): void => {
    pushToast({ message: err instanceof Error ? err.message : fallback, variant: 'error' });
  };
  const toggleDetail = async (plan: PlanView): Promise<void> => {
    if (expandedId === plan.id) {
      detailSeq.current += 1; // 收起：丢弃在途详情响应
      setExpandedId(null); setDetail(null); setEditing(false); setDetailLoading(false);
      return;
    }
    const seq = ++detailSeq.current;
    setExpandedId(plan.id); setDetail(null); setEditing(false); setDetailLoading(true);
    try {
      const { plan: fresh } = await getPlan(plan.id, token);
      if (seq !== detailSeq.current) return; // 后到旧响应不得覆盖新选中项
      setDetail(fresh);
    } catch (err) {
      if (seq !== detailSeq.current) return;
      fail(err, '加载计划详情失败');
      setExpandedId(null);
    } finally {
      if (seq === detailSeq.current) setDetailLoading(false);
    }
  };

  const runStatus = async (plan: PlanView, status: PlanStatus): Promise<void> => {
    setBusyId(plan.id);
    try {
      const { plan: updated } = await updatePlanStatus(plan.id, status, token);
      pushToast({ message: `计划已更新为「${STATUS_LABEL[status]}」`, variant: 'success' });
      if (expandedId === plan.id) setDetail(updated);
      reload();
    } catch (err) {
      fail(err, '更新计划状态失败');
    } finally {
      setBusyId(null);
    }
  };

  const submitCreate = async (): Promise<void> => {
    if (!sessionId) return;
    const checked = validateForm(formTitle, formRaw);
    if (typeof checked === 'string') {
      pushToast({ message: checked, variant: 'error' });
      return;
    }
    setCreating(true);
    try {
      await createSessionPlan(
        sessionId,
        { title: checked.title || undefined, steps: checked.titles.map((title) => ({ title })) },
        token,
      );
      setFormTitle(''); setFormRaw(''); setShowForm(false);
      pushToast({ message: '已新建计划', variant: 'success' });
      reload();
    } catch (err) {
      fail(err, '新建计划失败');
    } finally {
      setCreating(false);
    }
  };

  // 编辑区每条步骤一行「标题」（不展示 detail）；原 detail 在保存时按标题回填，
  // 用户新增/改名的步骤匹配不到原步骤 → 不携带 detail（详见 saveEdit）。
  const startEdit = (plan: PlanView): void => {
    setEditTitle(typeof plan.title === 'string' ? plan.title : '');
    setEditRaw(cleanSteps(plan.steps).map((s) => s.title).join('\n'));
    setEditing(true);
  };

  const saveEdit = async (plan: PlanView): Promise<void> => {
    const checked = validateForm(editTitle, editRaw);
    if (typeof checked === 'string') {
      pushToast({ message: checked, variant: 'error' });
      return;
    }
    // detail 保留策略：按标题匹配原步骤回填 detail；匹配不到（新增/改名）则无 detail。
    const base = cleanSteps(plan.steps);
    const steps: PlanStep[] = checked.titles.map((title) => {
      const orig = base.find((s) => s.title === title);
      return orig?.detail ? { title, detail: orig.detail } : { title };
    });
    setSaving(true);
    try {
      const { plan: updated } = await replacePlan(plan.id, { title: checked.title, steps }, token);
      setDetail(updated); setEditing(false);
      pushToast({ message: '已保存计划', variant: 'success' });
      reload();
    } catch (err) {
      fail(err, '保存计划失败');
    } finally {
      setSaving(false);
    }
  };

  const current = data && data.sessionId === sessionId ? data : null;
  const plans = cleanPlans(current, sessionId);
  const detailSteps = detail ? cleanSteps(detail.steps) : [];
  return (
    <section aria-label="计划">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-xs font-medium text-text-secondary">
          <ClipboardList size={12} />
          计划
        </h3>
        <button
          type="button" onClick={reload} disabled={!sessionId} aria-label="刷新计划"
          className="flex items-center gap-1 text-xs text-text-tertiary transition-colors hover:text-accent disabled:opacity-40"
        >
          <RefreshCw size={11} />
          刷新
        </button>
      </div>

      {!sessionId ? (
        <p className="text-xs text-text-tertiary">选择会话后显示计划。</p>
      ) : error && !loading ? (
        <p className="text-xs text-danger">{error}</p>
      ) : loading || !current ? (
        <p className="text-xs text-text-tertiary">加载中…</p>
      ) : plans.length === 0 ? (
        <p className="text-xs text-text-tertiary">本次会话还没有计划。</p>
      ) : (
        <ul className="space-y-1.5">
          {plans.map((plan) => {
            const open = expandedId === plan.id;
            const actions = NEXT_ACTIONS[plan.status] ?? [];
            return (
              <li key={plan.id} className="rounded-xl border border-border bg-bg-primary px-2 py-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="min-w-0 truncate text-xs font-medium text-text-primary" title={plan.title}>
                    {plan.title || '（未命名计划）'}
                  </p>
                  <span className="shrink-0 rounded bg-bg-inset px-1.5 py-0.5 text-xs text-text-secondary">
                    {STATUS_LABEL[plan.status] ?? plan.status}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-text-tertiary">
                  {plan.steps.length} 个步骤 · {formatRelativeTime(plan.updatedAt)}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  <button type="button" className={BTN} onClick={() => void toggleDetail(plan)}>
                    {open ? '收起' : '详情'}
                  </button>
                  {actions.map((action) => (
                    <button key={action.status} type="button" disabled={busyId === plan.id}
                      className={BTN} onClick={() => void runStatus(plan, action.status)}>
                      {action.label}
                    </button>
                  ))}
                  {open && detail && detail.id === plan.id && !editing && (
                    <button type="button" className={BTN} onClick={() => startEdit(detail)}>编辑</button>
                  )}
                </div>

                {open && detailLoading && <p className="mt-1 text-xs text-text-tertiary">加载中…</p>}
                {open && detail && detail.id === plan.id && !detailLoading && editing && (
                  <div className="mt-1.5 space-y-1">
                    <input aria-label="计划标题" className={INPUT} value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                    <textarea aria-label="计划步骤" placeholder="每行一个步骤标题" className={`${INPUT} min-h-16`}
                      value={editRaw} onChange={(e) => setEditRaw(e.target.value)} />
                    <div className="flex gap-1">
                      <button type="button" disabled={saving} className={BTN} onClick={() => void saveEdit(detail)}>保存</button>
                      <button type="button" className={BTN} onClick={() => setEditing(false)}>取消</button>
                    </div>
                  </div>
                )}
                {open && detail && detail.id === plan.id && !detailLoading && !editing && (
                  <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                    {detailSteps.length === 0 ? (
                      <li className="text-xs text-text-tertiary">（无步骤）</li>
                    ) : detailSteps.map((step, idx) => (
                      <li key={`${plan.id}-${idx}`} className="text-xs text-text-primary">
                        <span>{step.title}</span>
                        {step.detail && <p className="text-text-tertiary">{step.detail}</p>}
                      </li>
                    ))}
                  </ol>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {sessionId && (
        <div className="mt-1.5">
          {!showForm ? (
            <button type="button" className={BTN} onClick={() => setShowForm(true)}>新建计划</button>
          ) : (
            <div className="space-y-1 rounded-xl border border-border bg-bg-primary p-1.5">
              <input aria-label="新计划标题" placeholder="计划标题（可选）" className={INPUT}
                value={formTitle} onChange={(e) => setFormTitle(e.target.value)} />
              <textarea aria-label="新计划步骤" placeholder="每行一个步骤" className={`${INPUT} min-h-16`}
                value={formRaw} onChange={(e) => setFormRaw(e.target.value)} />
              <div className="flex gap-1">
                <button type="button" disabled={creating} className={BTN} onClick={() => void submitCreate()}>创建计划</button>
                <button type="button" className={BTN} onClick={() => setShowForm(false)}>取消</button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
