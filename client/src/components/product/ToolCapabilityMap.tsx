// ToolCapabilityMap —— 运行检视器空态：展示可用工具清单 + 风险等级分组。
// 只读展示，不复制 ToolsZone 的编辑逻辑；数据来自 GET /api/v1/tools。

import { useAsyncData } from '../../hooks/useAsyncData';
import { listTools } from '../../services/api-tools';
import { cn } from '../../lib/cn';
import { Boxes, ShieldAlert, ShieldCheck, TriangleAlert } from 'lucide-react';

const RISK_META: Record<'low' | 'medium' | 'high', { label: string; icon: typeof ShieldCheck; className: string }> = {
  low: { label: '低风险', icon: ShieldCheck, className: 'text-success' },
  medium: { label: '中风险', icon: TriangleAlert, className: 'text-warning' },
  high: { label: '高风险', icon: ShieldAlert, className: 'text-danger' },
};

const RISK_ORDER: Array<'low' | 'medium' | 'high'> = ['low', 'medium', 'high'];

export function ToolCapabilityMap() {
  const { data, error, loading } = useAsyncData(() => listTools(), [], {
    errorMessage: '加载工具列表失败',
  });

  if (loading && !data) {
    return <p className="text-xs text-text-tertiary">加载工具能力…</p>;
  }
  if (error) {
    return <p className="text-xs text-danger">{error}</p>;
  }
  if (!data) {
    return <p className="text-xs text-text-tertiary">暂无工具数据。</p>;
  }

  const tools = data.tools ?? [];
  const grouped = data.grouped ?? {};
  const total = tools.length;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1.5">
        <Boxes size={13} className="text-accent" />
        <span className="text-xs font-medium text-text-primary">工具能力地图</span>
        <span className="text-xs text-text-tertiary">{total} 个可用</span>
      </div>

      {RISK_ORDER.map((risk) => {
        const names = grouped[risk] ?? [];
        if (names.length === 0) return null;
        const meta = RISK_META[risk];
        const Icon = meta.icon;
        return (
          <section key={risk} aria-label={`${meta.label}工具`}>
            <div className="mb-1 flex items-center gap-1.5">
              <Icon size={11} className={cn(meta.className)} />
              <span className="text-xs font-medium text-text-secondary">{meta.label}</span>
              <span className="text-xs text-text-tertiary">{names.length}</span>
            </div>
            <div className="flex flex-wrap gap-1">
              {names.map((name) => (
                <span
                  key={name}
                  className={cn(
                    'rounded border px-1.5 py-0.5 font-mono text-xs',
                    risk === 'low' && 'border-border text-text-secondary',
                    risk === 'medium' && 'border-warning/40 text-warning',
                    risk === 'high' && 'border-danger/40 text-danger',
                  )}
                >
                  {name}
                </span>
              ))}
            </div>
          </section>
        );
      })}

      <p className="text-xs text-text-tertiary">
        高风险工具（写文件、执行命令等）调用前会按审批等级先请示你。
      </p>
    </div>
  );
}