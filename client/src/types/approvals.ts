// R149-B4：自 types/index.ts 按领域原样切出（仅搬移声明，字段零变化）。
import type { EffectPreview, RiskLevel } from './tools';

// ── 审批（AC-04 / AC-06 / AC-10） ────────────────────────────

export type ApprovalDecision = 'allow_once' | 'allow_session' | 'reject' | 'revise';

/** 审批回执的呈现档位（404/409-already/410 → inline；409-mismatch → danger） */
export type ApprovalReceiptLevel = 'inline' | 'danger' | 'aborted';

export interface ApprovalReceipt {
  level: ApprovalReceiptLevel;
  message: string;
  /** 该挑战是否已被锁定（按钮全 disabled） */
  disabled: boolean;
  /** 需要的恢复动作（reload-args = 重新加载服务端参数） */
  action?: 'reload-args';
}

export interface ApprovalVM {
  approvalId: string;
  callId: string;
  token: string;
  name: string;
  displayName?: string;
  arguments: Record<string, unknown>;
  risk: RiskLevel;
  approvalMode: 'soft' | 'hard' | 'two_step';
  /** 为何拦下（影响范围 + 白名单/边界原因） */
  reason: string;
  expiresAt: number;
  mismatchCount: number;
  /** R6：不可逆操作的后果预览（可撤销路径为 null，不前置打断） */
  effect?: EffectPreview | null;
  receipt?: ApprovalReceipt;
  /** 移动端 ActionSheet 收起（≠ 拒绝） */
  collapsed?: boolean;
  /** 两步确认：当前是第几步确认（1-based）；非 two_step 模式不存在 */
  pass?: number;
  /** 两步确认：总共需要几步（two_step 固定为 2） */
  totalPasses?: number;
  /** 两步确认：用户已确认某非终步、等待下一步挑战到达前的瞬态锁定（按钮禁用） */
  awaitingNextStep?: boolean;
}
