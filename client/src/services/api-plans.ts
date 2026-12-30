// 可编辑计划（Plan）端点：会话维度的计划列表 / 详情 / 新建 / 整体替换 / 状态流转。
// 服务端挂载在 /api/v1 下（server/src/routes/plan.routes.ts），全部需设备令牌归属校验。
import { get, send } from './api-http';

export type PlanStatus = 'draft' | 'approved' | 'running' | 'done' | 'cancelled';

export interface PlanStep {
  title: string;
  detail?: string;
}

export interface PlanInput {
  title?: string;
  steps: PlanStep[];
}

export interface PlanView {
  id: string;
  sessionId: string;
  runId: string | null;
  title: string;
  status: PlanStatus;
  steps: PlanStep[];
  createdAt: number;
  updatedAt: number;
}

/** GET /api/v1/sessions/:sessionId/plans —— 列出该会话下的全部计划（按最近更新倒序） */
export async function listSessionPlans(
  sessionId: string,
  deviceToken?: string | null,
): Promise<{ sessionId: string; plans: PlanView[] }> {
  return get<{ sessionId: string; plans: PlanView[] }>(
    `/sessions/${encodeURIComponent(sessionId)}/plans`,
    { deviceToken },
  );
}

/** GET /api/v1/plans/:planId —— 单个计划详情（最新步骤与状态） */
export async function getPlan(
  planId: string,
  deviceToken?: string | null,
): Promise<{ plan: PlanView }> {
  return get<{ plan: PlanView }>(`/plans/${encodeURIComponent(planId)}`, { deviceToken });
}

/** POST /api/v1/sessions/:sessionId/plans —— 新建计划（初始状态恒为 draft） */
export async function createSessionPlan(
  sessionId: string,
  input: PlanInput,
  deviceToken?: string | null,
): Promise<{ plan: PlanView }> {
  return send<{ plan: PlanView }>(
    `/sessions/${encodeURIComponent(sessionId)}/plans`,
    input,
    'POST',
    deviceToken,
  );
}

/** PUT /api/v1/plans/:planId —— 整体替换标题与步骤（幂等） */
export async function replacePlan(
  planId: string,
  input: PlanInput,
  deviceToken?: string | null,
): Promise<{ plan: PlanView }> {
  return send<{ plan: PlanView }>(`/plans/${encodeURIComponent(planId)}`, input, 'PUT', deviceToken);
}

/** PATCH /api/v1/plans/:planId/status —— 状态流转（非法流转 409 PLAN_INVALID_TRANSITION） */
export async function updatePlanStatus(
  planId: string,
  status: PlanStatus,
  deviceToken?: string | null,
): Promise<{ plan: PlanView }> {
  return send<{ plan: PlanView }>(
    `/plans/${encodeURIComponent(planId)}/status`,
    { status },
    'PATCH',
    deviceToken,
  );
}
