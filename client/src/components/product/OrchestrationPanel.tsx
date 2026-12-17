/**
 * 模型编排面板（A/C 刀：修饰槽 Refine + 思考槽 Reasoner；执行槽只读展示）。
 *
 * 设计取舍：
 *  - 思考槽有「关闭 / 跟随执行模型 / 指定模型」三态。设计裁决 3：后端「关闭」与
 *    「跟随」等价（都不产生独立调用），UI 仍分开呈现并在脚注说明——用户需要知道
 *    「跟随」不是换模型，只是沿用执行模型。
 *  - 试用态（无自有 Key）不静默隐藏：明确提示「配置自己的 Key 后启用」。
 *  - 成本仅给「示意估算 · 非账单」的定性说明：真实计费在 run_report.slotCost 里。
 *  - 降级原因来自 runStore.degradedSlots（SSE 帧或 run_report 补齐），面板内可见。
 */

import { useEffect, useState } from 'react';
import { Bot, X } from 'lucide-react';
import { useSettingsStore } from '../../stores/settingsStore';
import { useOrchestrationStore } from '../../stores/orchestrationStore';
import { useRunStore } from '../../stores/runStore';
import type { SlotConfig, SlotDegradeReason } from '../../types/orchestration';
import { cn } from '../../lib/cn';

const REASON_LABEL: Record<SlotDegradeReason, string> = {
  missing_slot_key: '槽位 Provider 与执行模型不同，缺独立密钥',
  slot_unavailable_in_trial: '免费试用期间不可用',
  timeout: '槽位模型响应超时',
  upstream_error: '槽位模型上游报错',
  invalid_json: '修饰模型未返回合法 JSON',
  schema_invalid: '任务书字段不完整',
  empty: '思考模型返回空内容',
  circuit_open: '连续失败触发熔断，暂时停用',
};

type ReasonerMode = 'off' | 'follow' | 'custom';

export function OrchestrationPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const settings = useSettingsStore((s) => s.settings);
  const refine = useOrchestrationStore((s) => s.refine);
  const setRefine = useOrchestrationStore((s) => s.setRefine);
  const reasoner = useOrchestrationStore((s) => s.reasoner);
  const setReasoner = useOrchestrationStore((s) => s.setReasoner);
  const degraded = useRunStore((s) => s.degradedSlots);
  const [provider, setProvider] = useState(refine?.provider ?? settings.provider);
  const [model, setModel] = useState(refine?.model ?? '');
  const [mode, setMode] = useState<ReasonerMode>(reasoner === null ? 'off' : reasoner === 'follow' ? 'follow' : 'custom');
  const [rProvider, setRProvider] = useState(reasoner && reasoner !== 'follow' ? reasoner.provider : settings.provider);
  const [rModel, setRModel] = useState(reasoner && reasoner !== 'follow' ? reasoner.model : '');
  const [rBaseUrl, setRBaseUrl] = useState(reasoner && reasoner !== 'follow' ? (reasoner.baseUrl ?? '') : '');
  const [rApiKey, setRApiKey] = useState(reasoner && reasoner !== 'follow' ? (reasoner.apiKey ?? '') : '');
  // 保存被拒的原因。空串 = 无错误。
  // 为什么需要它：applyReasoner 在 provider/model 为空时会把整份配置（含用户刚输入的
  // 密钥）静默丢弃——用户点了保存、密钥消失、界面无任何反馈。后端 schema 对
  // 「reasonerApiKey 无 provider」是 400，前端不能比后端更沉默。
  const [saveError, setSaveError] = useState('');

  // 每次打开都从 store 同步一次草稿：别处（设置页入口）可能刚改过。
  useEffect(() => {
    if (!open) return;
    setProvider(refine?.provider ?? settings.provider);
    setModel(refine?.model ?? '');
    setMode(reasoner === null ? 'off' : reasoner === 'follow' ? 'follow' : 'custom');
    setRProvider(reasoner && reasoner !== 'follow' ? reasoner.provider : settings.provider);
    setRModel(reasoner && reasoner !== 'follow' ? reasoner.model : '');
    setRBaseUrl(reasoner && reasoner !== 'follow' ? (reasoner.baseUrl ?? '') : '');
    setRApiKey(reasoner && reasoner !== 'follow' ? (reasoner.apiKey ?? '') : '');
  }, [open, refine?.provider, refine?.model, reasoner, settings.provider]);

  if (!open) return null;

  const enabled = refine !== null;
  const refineDegraded = degraded.find((item) => item.slot === 'refine');
  const reasonerDegraded = degraded.find((item) => item.slot === 'reasoner');
  // 无自有 Key 时服务端按兜底 Key 运行，槽位会被禁用（与 isFallback 一致）。
  const trial = !settings.apiKey.trim();
  // 空值即「关闭」：normalize 只接受 provider+model 都非空的配置。
  const apply = () => setRefine(provider.trim() && model.trim() ? { provider: provider.trim(), model: model.trim() } : null);
  const applyReasoner = () => {
    setSaveError('');
    if (mode === 'off') setReasoner(null);
    else if (mode === 'follow') setReasoner('follow');
    else {
      const base: SlotConfig | null = rProvider.trim() && rModel.trim() ? { provider: rProvider.trim(), model: rModel.trim() } : null;
      if (!base) {
        // 有密钥/Base URL 却没有 provider/model：拒绝保存并说明原因。
        // 静默丢弃会让用户以为「已保存」，实际下一次请求就降级回执行模型。
        if (rBaseUrl.trim() || rApiKey.trim()) {
          setSaveError('已填写 Base URL / API Key，但 provider 与思考模型名不能为空——否则这些配置会被丢弃。');
          return;
        }
        setReasoner(null);
        return;
      }
      // v1.1：跨 Provider 时可携带自己的 Base URL 与密钥（有值才写入）。
      if (rBaseUrl.trim()) base.baseUrl = rBaseUrl.trim();
      if (rApiKey.trim()) base.apiKey = rApiKey.trim();
      setReasoner(base);
    }
  };

  const inputCls = 'rounded-md border border-border bg-bg-primary px-2 py-1 text-xs text-text-primary focus:border-accent';
  const btnCls = 'rounded-md border px-2.5 py-1 text-xs';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" role="dialog" aria-label="模型编排">
      <div className="max-h-[90vh] w-[min(92vw,560px)] overflow-y-auto rounded-lg border border-border bg-bg-primary p-4 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-sm font-medium text-text-primary">
            <Bot size={15} className="text-accent" />
            模型编排
          </h2>
          <button type="button" onClick={onClose} aria-label="关闭" className="rounded p-1 text-text-tertiary hover:text-text-primary">
            <X size={15} />
          </button>
        </div>

        <div className="mt-3 rounded-md border border-border-subtle bg-bg-tertiary px-3 py-2 text-xs text-text-secondary">
          <span className="text-text-tertiary">执行模型</span>
          <div className="mt-0.5 text-text-primary">
            {settings.provider} / {settings.model || '（未选择）'}
          </div>
        </div>

        {trial && (
          <div role="note" className="mt-3 rounded-md border border-warning bg-warning-subtle px-3 py-2 text-xs text-warning">
            免费试用期间不可用，配置自己的 API Key 后启用。
          </div>
        )}

        <div className="mt-3 rounded-md border border-border px-3 py-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-primary">修饰槽 · 任务书（Refine）</span>
            <span className={enabled ? 'text-xs text-success' : 'text-xs text-text-tertiary'}>{enabled ? '已启用' : '未启用'}</span>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-text-tertiary">
            先由修饰模型把请求整理成任务书，再交给执行模型。仅同 Provider 生效；失败自动降级并在此提示。
          </p>
          <div className="mt-2 flex gap-2">
            <input value={provider} onChange={(e) => setProvider(e.target.value)} placeholder="provider" className={cn(inputCls, 'w-1/3')} />
            <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="修饰模型名称" className={cn(inputCls, 'flex-1')} />
          </div>
          <div className="mt-2 flex items-center gap-2">
            <button type="button" onClick={apply} className={cn(btnCls, 'border-accent text-accent hover:bg-accent-subtle')}>
              启用
            </button>
            <button
              type="button"
              onClick={() => {
                setRefine(null);
                setModel('');
              }}
              className={cn(btnCls, 'border-border text-text-secondary hover:border-danger hover:text-danger')}
            >
              关闭
            </button>
            <span className="ml-auto text-[11px] text-text-tertiary">成本为示意估算，非账单</span>
          </div>
        </div>

        <div className="mt-3 rounded-md border border-border px-3 py-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-text-primary">思考槽 · 规划（Reasoner）</span>
            <span className={mode === 'off' ? 'text-xs text-text-tertiary' : 'text-xs text-success'}>
              {mode === 'off' ? '关闭' : mode === 'follow' ? '跟随执行模型' : '指定模型'}
            </span>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-text-tertiary">
            由思考模型在动手前产出规划。开启后具备独立超时与熔断，失败自动回退执行模型，任务不中断。
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {([
              ['off', '关闭'],
              ['follow', '跟随执行模型'],
              ['custom', '指定模型'],
            ] as Array<[ReasonerMode, string]>).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setMode(value)}
                className={cn(btnCls, mode === value ? 'border-accent text-accent' : 'border-border text-text-secondary')}
              >
                {label}
              </button>
            ))}
          </div>
          {mode === 'custom' && (
            <div className="mt-2 flex gap-2">
              <input value={rProvider} onChange={(e) => setRProvider(e.target.value)} placeholder="provider" className={cn(inputCls, 'w-1/3')} />
              <input value={rModel} onChange={(e) => setRModel(e.target.value)} placeholder="思考模型名称" className={cn(inputCls, 'flex-1')} />
            </div>
          )}
          {mode === 'custom' && (
            <div className="mt-1.5 flex gap-2">
              <input value={rBaseUrl} onChange={(e) => setRBaseUrl(e.target.value)} placeholder="Base URL（如 https://host/v2；跨 Provider 必填）" className={cn(inputCls, 'flex-1')} />
              <input value={rApiKey} onChange={(e) => setRApiKey(e.target.value)} type="password" placeholder="API Key（跨 Provider 必填；仅存本浏览器会话）" className={cn(inputCls, 'flex-1')} />
            </div>
          )}
          {mode === 'custom' && rApiKey.trim() && (
            <p className="mt-1 text-[10px] leading-relaxed text-text-tertiary">密钥仅存 sessionStorage（随标签页关闭失效），不进 localStorage / 服务端。</p>
          )}
          {mode === 'custom' && rProvider.trim() && rProvider.trim() !== settings.provider && !rApiKey.trim() && (
            <p className="mt-1 text-[10px] leading-relaxed text-warning">
              跨 Provider 槽位缺少密钥：思考槽将降级回退执行模型。密钥仅存本标签页，重新输入并保存即可恢复。
            </p>
          )}
          <div className="mt-2 flex items-center gap-2">
            <button type="button" onClick={applyReasoner} className={cn(btnCls, 'border-accent text-accent hover:bg-accent-subtle')}>
              保存
            </button>
            <span className="ml-auto text-[11px] text-text-tertiary">「关闭」与「跟随执行模型」结果一致（均不产生独立调用）</span>
          </div>
          {saveError && (
            <p role="alert" className="mt-1 text-[10px] leading-relaxed text-warning">{saveError}</p>
          )}
        </div>

        {refineDegraded && (
          <div role="alert" className="mt-3 rounded-md border border-warning bg-warning-subtle px-3 py-2 text-xs text-warning">
            本次修饰槽已降级：{REASON_LABEL[refineDegraded.reason as SlotDegradeReason] ?? refineDegraded.reason}
            {refineDegraded.detail ? `（${refineDegraded.detail}）` : ''}
          </div>
        )}
        {reasonerDegraded && (
          <div role="alert" className="mt-2 rounded-md border border-warning bg-warning-subtle px-3 py-2 text-xs text-warning">
            本次思考槽已降级：{REASON_LABEL[reasonerDegraded.reason as SlotDegradeReason] ?? reasonerDegraded.reason}
            {reasonerDegraded.detail ? `（${reasonerDegraded.detail}）` : ''}
          </div>
        )}
      </div>
    </div>
  );
}