/**
 * 「编排」入口：一个按钮 + 面板。
 *
 * 为什么独立成壳：ProviderZone 与 AgentWorkbench 都已接近行数棘轮上限，
 * 挂载点只加一行 import + 一行组件，全部展开状态与逻辑收在这个壳里。
 * 两处入口共用同一个 orchestrationStore，配置天然同步。
 */

import { useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { OrchestrationPanel } from './OrchestrationPanel';

export function OrchestrationEntry({ compact = false }: { compact?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs text-text-secondary transition-colors duration-150 hover:border-accent hover:text-accent"
      >
        <SlidersHorizontal size={12} />
        {compact ? null : '编排'}
      </button>
      <OrchestrationPanel open={open} onClose={() => setOpen(false)} />
    </>
  );
}