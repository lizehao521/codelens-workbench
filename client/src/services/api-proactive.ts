// 主动型（A 例行任务 / B 自生工作提案）端点 —— 与 server/src/routes/{routines,proposals}.routes.ts 对齐。
//
// 为什么单独一个文件：api.ts 已经只是一层再导出，新域按既有拆分原则各自成件
// （api-sandbox / api-observability / api-judge…），零散塞回 api.ts 会让它重新变成杂物间。

import { get, send, withQuery } from './api-http';
import { currentDeviceToken } from '../lib/device-store';

/** 例行任务（routines 行 + enabled 布尔）。 */
export interface Routine {
  id: string;
  title: string;
  prompt: string;
  cron: string;
  enabled: boolean;
  lastRunAt: number | null;
  nextRunAt: number | null;
  lastSkipReason: string | null;
  createdAt: number;
  updatedAt: number;
}

/** 每日预算读数：limit=0 表示不限，remaining 为 null。 */
export interface RoutineBudget {
  used: number;
  limit: number;
  day: string;
  exhausted: boolean;
  remaining: number | null;
}

export type ProposalStatus = 'pending' | 'approved' | 'rejected' | 'done';

export interface WorkProposal {
  id: string;
  title: string;
  why: string | null;
  source: string;
  status: ProposalStatus;
  createdAt: number;
  decidedAt: number | null;
}

export interface GenerateProposalsResult {
  created: WorkProposal[];
  duplicated: number;
  scanned: number;
}

// ── A｜例行任务 ───────────────────────────────────────────────────────────────
export async function listRoutines(deviceToken?: string | null): Promise<{ items: Routine[] }> {
  return get('/routines', { deviceToken: deviceToken ?? currentDeviceToken() });
}

export async function createRoutine(input: {
  title: string;
  prompt: string;
  cron: string;
  enabled?: boolean;
}, deviceToken?: string | null): Promise<{ routine: Routine }> {
  return send('/routines', input, 'POST', deviceToken ?? currentDeviceToken());
}

export async function patchRoutine(
  id: string,
  patch: { title?: string; prompt?: string; cron?: string; enabled?: boolean },
  deviceToken?: string | null,
): Promise<{ routine: Routine }> {
  return send(`/routines/${encodeURIComponent(id)}`, patch, 'PATCH', deviceToken ?? currentDeviceToken());
}

export async function deleteRoutine(id: string, deviceToken?: string | null): Promise<void> {
  await send(`/routines/${encodeURIComponent(id)}`, undefined, 'DELETE', deviceToken ?? currentDeviceToken());
}

/** 立刻触发一次（服务端会先过预算闸，超限返回 429）。 */
export async function runRoutine(id: string, deviceToken?: string | null): Promise<{ routine: Routine; sessionId: string }> {
  return send(`/routines/${encodeURIComponent(id)}/run`, {}, 'POST', deviceToken ?? currentDeviceToken());
}

export async function getRoutineBudget(deviceToken?: string | null): Promise<RoutineBudget> {
  return get('/routines/budget', { deviceToken: deviceToken ?? currentDeviceToken() });
}

// ── B｜工作提案 ───────────────────────────────────────────────────────────────
export async function listProposals(status?: ProposalStatus, deviceToken?: string | null): Promise<{ items: WorkProposal[] }> {
  return get(withQuery('/proposals', { status }), { deviceToken: deviceToken ?? currentDeviceToken() });
}

/** 扫描 backlog / 进行中的计划，产出待批提案（**不会自动执行**）。 */
export async function generateProposals(deviceToken?: string | null): Promise<GenerateProposalsResult> {
  return send('/proposals/generate', {}, 'POST', deviceToken ?? currentDeviceToken());
}

/** 批准：服务端创建会话并触发 run；返回新会话 id 供前端跳转。 */
export async function approveProposal(id: string, deviceToken?: string | null): Promise<{ proposal: WorkProposal; sessionId: string }> {
  return send(`/proposals/${encodeURIComponent(id)}/approve`, {}, 'POST', deviceToken ?? currentDeviceToken());
}

export async function rejectProposal(id: string, deviceToken?: string | null): Promise<{ proposal: WorkProposal }> {
  return send(`/proposals/${encodeURIComponent(id)}/reject`, {}, 'POST', deviceToken ?? currentDeviceToken());
}
