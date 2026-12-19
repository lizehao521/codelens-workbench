// ApprovalFacts —— 审批卡「首屏三要素」（移动端 / 无障碍 / 功能真相共识）
// 三要素 = 状态 / 风险等级 / 影响范围。
//
// 设计裁决：小屏首屏必须一眼看清「这是什么状态、有多大风险、会动到什么」，
// 不靠颜色单独传意（WCAG 1.4.1）——每个要素都带文字标签，风险另有图形符号。
//
// 功能真相裁决：原型里的「本次成本 ¥」在真实契约里没有数据源——ApprovalVM
// 不含逐次成本字段，成本在 run 结束才由 usage 结算。按「不伪造数据」原则，
// 第三要素改用服务端确实下发的 `effect`（影响条目数 / 可逆性）：这才是人
// 在放行前真正能核实、且服务端能证明的事实。绝不虚构一个金额。
//
// 本文件是纯展示 + 纯函数，便于单测；不引入 hooks，不产生副作用。

import { CircleHelp, FileWarning, RotateCcw, ShieldCheck, ShieldX } from 'lucide-react';
import type { ApprovalVM, EffectPreview, RiskLevel } from '../../types';
import { cn } from '../../lib/cn';
import { formatCount } from '../../lib/tool-format';

export const RISK_LABEL: Record<RiskLevel, string> = {
  low: '低风险',
  medium: '中风险',
  high: '高风险',
};

export const RISK_HINT: Record<RiskLevel, string> = {
  low: '低风险：通常是只读或可逆操作。',
  medium: '中风险：会改动内容，但一般可恢复。',
  high: '高风险：可能造成不可逆影响，请仔细核对下方改动。',
};

/** 未知 risk 枚举的兜底：安全提示不允许静默空白（Round 27 契约） */
export function riskLabelOf(risk: RiskLevel | string): string {
  return RISK_LABEL[risk as RiskLevel] ?? '未知风险';
}
export function riskHintOf(risk: RiskLevel | string): string {
  return RISK_HINT[risk as RiskLevel] ?? '未知风险等级：无法判断影响，请谨慎确认。';
}

/**
 * 由服务端 effect 推导「影响范围」的可核实描述。
 * - 无 effect（effect=null/undefined）→ 未检测到写入，标「无文件写入」（不虚构）。
 * - 有 effect → 显示条目数 + 可逆性；条目数未知时只给可逆性，不编造数字。
 */
export interface ImpactFact {
  /** 简短主文案，如「3 项改动 · 可恢复」 */
  value: string;
  /** 是否不可逆（用于冗余编码：图标 + 文字 + 颜色，不只靠色相） */
  irreversible: boolean;
  /** 无 effect 时为真 */
  none: boolean;
  title: string;
}

export function impactFactOf(effect: EffectPreview | null | undefined): ImpactFact {
  if (!effect) {
    return {
      value: '无文件写入',
      irreversible: false,
      none: true,
      title: '服务端未报告写入副作用；这不等于绝对安全，仍以审批策略为准。',
    };
  }
  // 不可逆（reversible=false）与可恢复（recoverable）是两个独立维度：
  // 一个操作可以「本身不可逆、但可用写前快照恢复」。恢复文案必须与 ToolApprovalBar
  // 后果预览同源、按 recoverable 说「可恢复 / 不可恢复」，否则会误导用户。
  // 颜色 / 图形冗余编码同样跟随 recoverable，保证「不可恢复」才亮危险色，
  // 不会出现红警示图标旁写着「可恢复」的自相矛盾。操作整体的高低风险由
  // 「风险等级」要素单独表达，不在此重复。
  const irreversible = effect.recoverable === false;
  const count = typeof effect.itemCount === 'number' ? formatCount(effect.itemCount) : null;
  const scope = count !== null ? `${count} 项改动` : '有改动';
  const recovery = effect.recoverable ? '可恢复' : '不可恢复';
  return {
    value: `${scope} · ${recovery}`,
    irreversible,
    none: false,
    title: effect.summary || '以服务端后果预览为准；不可逆项不会被撤销。',
  };
}

export interface ApprovalFactsProps {
  approval: ApprovalVM;
}

/**
 * 首屏三要素条。只读消费 approval，不接管任何交互——决策按钮仍在 ToolApprovalBar。
 */
export function ApprovalFacts({ approval }: ApprovalFactsProps) {
  const risk = riskLabelOf(approval.risk);
  const riskHint = riskHintOf(approval.risk);
  const impact = impactFactOf(approval.effect);

  return (
    <div
      className="mt-2 grid grid-cols-3 gap-1.5"
      role="group"
      aria-label="审批首屏三要素：状态、风险等级、影响范围"
    >
      {/* 要素一：状态（当前待确认；细节如两步进度仍由审批条主体呈现） */}
      <div className="rounded border border-border-subtle bg-bg-primary p-1.5">
        <div className="flex items-center gap-1 text-[10px] text-text-tertiary">
          <CircleHelp size={10} aria-hidden="true" />
          状态
        </div>
        <div className="mt-0.5 truncate text-xs font-medium text-warning" title="等待你的决定；倒计时结束后此挑战将失效。">
          待你确认
        </div>
      </div>

      {/* 要素二：风险等级（文字 + 图形 + 颜色三重冗余） */}
      <div className="rounded border border-border-subtle bg-bg-primary p-1.5">
        <div className="flex items-center gap-1 text-[10px] text-text-tertiary">
          <ShieldCheck size={10} aria-hidden="true" />
          风险等级
        </div>
        <div
          className={cn(
            'mt-0.5 flex items-center gap-1 truncate text-xs font-medium',
            approval.risk === 'high' ? 'text-danger' : 'text-text-primary',
          )}
          title={riskHint}
          aria-label={`风险等级：${risk}。${riskHint}`}
        >
          {approval.risk === 'high' ? <ShieldX size={11} aria-hidden="true" /> : <ShieldCheck size={11} aria-hidden="true" />}
          <span className="truncate">{risk}</span>
        </div>
      </div>

      {/* 要素三：影响范围（来自服务端 effect，可核实；不伪造金额） */}
      <div className="rounded border border-border-subtle bg-bg-primary p-1.5">
        <div className="flex items-center gap-1 text-[10px] text-text-tertiary">
          <FileWarning size={10} aria-hidden="true" />
          影响范围
        </div>
        <div
          className={cn(
            'mt-0.5 flex items-center gap-1 truncate text-xs font-medium',
            impact.irreversible ? 'text-danger' : impact.none ? 'text-text-secondary' : 'text-text-primary',
          )}
          title={impact.title}
          aria-label={`影响范围：${impact.value}。${impact.title}`}
        >
          {impact.irreversible ? (
            <FileWarning size={11} aria-hidden="true" />
          ) : impact.none ? (
            <ShieldCheck size={11} aria-hidden="true" />
          ) : (
            <RotateCcw size={11} aria-hidden="true" />
          )}
          <span className="truncate">{impact.value}</span>
        </div>
      </div>
    </div>
  );
}
