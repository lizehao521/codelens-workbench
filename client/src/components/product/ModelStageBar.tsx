// ModelStageBar —— C 刀：模型阶段条「准备 → Refine → 思考 → 执行 → 回灌」。
// 为什么只画已启用的段：未启用却留一段灰色占位，等于把「没发生的事」当信息，
// 反而稀释真正在跑的段；双槽皆关时整条不渲染，缺省单模型界面保持原样。

import { Layers } from 'lucide-react';
import { useRunStore } from '../../stores/runStore';
import { cn } from '../../lib/cn';
import type { AgentStagePayload } from '../../types';

type Stage = AgentStagePayload['stage'];
type SegmentKey = 'prepare' | 'refine' | 'reasoner' | 'execute' | 'report';

const SEGMENTS: ReadonlyArray<{ key: SegmentKey; label: string }> = [
  { key: 'prepare', label: '准备' },
  { key: 'refine', label: 'Refine' },
  { key: 'reasoner', label: '思考' },
  { key: 'execute', label: '执行' },
  { key: 'report', label: '回灌' },
];

/**
 * 阶段 → 段位：只有 refining / planning 有专属段，其余（connecting、content、
 * reasoning、tool_call、observing…）都发生在执行段内部。
 */
function segmentOf(stage: Stage | null): SegmentKey {
  if (stage === 'refining') return 'refine';
  if (stage === 'planning') return 'reasoner';
  if (stage === 'done') return 'report';
  return 'execute';
}

export function ModelStageBar() {
  const stageHistory = useRunStore((s) => s.stageHistory);
  const report = useRunStore((s) => s.report);
  const degradedSlots = useRunStore((s) => s.degradedSlots);
  const streaming = useRunStore((s) => s.streaming);

  // 三种证据任一成立即认为该槽启用：报告里的用量、降级事实、或本 run 的阶段帧。
  // 阶段帧在 run 进行中就能命中，不必等 run_report 到达才亮段。
  const refineUsed =
    !!report?.slotCost?.refine ||
    degradedSlots.some((item) => item.slot === 'refine') ||
    stageHistory.some((item) => item.stage === 'refining');
  const reasonerUsed =
    !!report?.slotCost?.reasoner ||
    degradedSlots.some((item) => item.slot === 'reasoner') ||
    stageHistory.some((item) => item.stage === 'planning');

  if (!refineUsed && !reasonerUsed) return null;

  const visible = SEGMENTS.filter((seg) => {
    if (seg.key === 'refine') return refineUsed;
    if (seg.key === 'reasoner') return reasonerUsed;
    return true;
  });
  const current: SegmentKey | null = streaming
    ? segmentOf(stageHistory[stageHistory.length - 1]?.stage ?? null)
    : stageHistory.length > 0
      ? 'report'
      : null;
  const degraded = new Set(degradedSlots.map((item) => item.slot));

  return (
    <div className="mb-2 flex items-center gap-1.5" data-testid="model-stage-bar" aria-label="模型阶段">
      <Layers size={12} className="shrink-0 text-text-tertiary" aria-hidden="true" />
      <ol className="flex min-w-0 flex-wrap items-center gap-1">
        {visible.map((seg, index) => {
          const isDegraded =
            (seg.key === 'refine' && degraded.has('refine')) ||
            (seg.key === 'reasoner' && degraded.has('reasoner'));
          const isCurrent = seg.key === current;
          return (
            <li key={seg.key} className="flex items-center gap-1">
              {index > 0 && (
                <span className="text-xs text-text-tertiary" aria-hidden="true">
                  →
                </span>
              )}
              <span
                className={cn(
                  'rounded px-1.5 py-0.5 text-xs',
                  isCurrent ? 'bg-accent-subtle text-accent' : 'text-text-tertiary',
                  // 降级段用删除线 + 徽标双通道表达：仅靠颜色会被色弱用户漏看。
                  isDegraded && 'line-through',
                )}
              >
                {seg.label}
                {isDegraded && (
                  <span className="ml-1 rounded bg-warning-subtle px-1 text-warning no-underline">降级</span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}