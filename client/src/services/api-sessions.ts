// 会话端点（自 api.ts 拆出；公开导出面不变）
import type { SessionDetail, SessionListResponse, ServerSession } from '../types';
import { BASE, parseErrorResponse, REQUEST_TIMEOUT_MS, send } from './api-http';

/** GET /api/v1/sessions —— 列表（带 X-Device-Token 时只返回本设备会话）
 * 片4：project 过滤（按归档分组拉取）。 */
export async function listSessions(
  deviceToken?: string | null,
  project?: string | null,
): Promise<SessionListResponse> {
  const query = project ? `?limit=100&project=${encodeURIComponent(project)}` : '?limit=100';
  const res = await fetch(`${BASE}/sessions${query}`, {
    headers: deviceToken ? { 'X-Device-Token': deviceToken } : undefined,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return (await res.json()) as SessionListResponse;
}

/** 片4 跨会话检索：GET /api/v1/sessions/search?q=...（设备作用域，摘要命中优先）。 */
export async function searchSessions(
  query: string,
  deviceToken?: string | null,
): Promise<{ items: Array<{
  sessionId: string;
  title: string;
  project: string;
  updatedAt: number;
  source: 'summary' | 'message';
  snippet: string;
}> }> {
  const res = await fetch(
    `${BASE}/sessions/search?q=${encodeURIComponent(query)}`,
    { headers: deviceToken ? { 'X-Device-Token': deviceToken } : undefined, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
  );
  if (!res.ok) throw await parseErrorResponse(res);
  return (await res.json()) as { items: Array<{
    sessionId: string;
    title: string;
    project: string;
    updatedAt: number;
    source: 'summary' | 'message';
    snippet: string;
  }> };
}

/** 片4 手动摘要刷新（规则式重生成，覆盖旧摘要）。 */
export async function refreshSessionSummary(
  sessionId: string,
  deviceToken?: string | null,
): Promise<{ summary: unknown }> {
  return send(`/sessions/${encodeURIComponent(sessionId)}/summary`, {}, 'POST', deviceToken);
}

/** 片4 手动摘要刷新（规则式重生成，覆盖旧摘要）。 */
/** POST /api/v1/sessions —— 创建；recoveryCode 只此一次明文。
 * deviceToken：携带现有设备令牌时服务端复用同一令牌（BUG-8 方案 B），
 * 新会话与既有会话共享令牌，列表聚合可见；缺省时服务端新签发。 */
export async function createSession(input: {
  provider: string;
  model: string;
  title?: string;
}, deviceToken?: string | null): Promise<{ session: ServerSession; recoveryCode: string; deviceToken: string }> {
  return send('/sessions', input, 'POST', deviceToken);
}

/** GET /api/v1/sessions/:id —— 详情（消息 + 工具调用 + 审批） */
export async function getSessionDetail(
  sessionId: string,
  deviceToken?: string | null,
): Promise<SessionDetail> {
  const res = await fetch(`${BASE}/sessions/${encodeURIComponent(sessionId)}`, {
    headers: deviceToken ? { 'X-Device-Token': deviceToken } : undefined,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return (await res.json()) as SessionDetail;
}

/** PATCH /api/v1/sessions/:id —— 重命名 / 改模型 */
export async function patchSession(
  sessionId: string,
  patch: { title?: string; model?: string; channelMode?: 'auto' | 'native' | 'react'; project?: string },
  deviceToken?: string | null,
): Promise<{ session: ServerSession }> {
  return send(`/sessions/${encodeURIComponent(sessionId)}`, patch, 'PATCH', deviceToken);
}

/** DELETE /api/v1/sessions/:id —— 删除（级联） */
export async function deleteSession(sessionId: string, deviceToken?: string | null): Promise<void> {
  await send(`/sessions/${encodeURIComponent(sessionId)}`, undefined, 'DELETE', deviceToken);
}

/** POST /api/v1/sessions/:id/recovery-code —— 重生成（旧码立即失效；需设备令牌归属校验） */
export async function regenerateRecoveryCode(sessionId: string, deviceToken?: string | null): Promise<{ recoveryCode: string }> {
  return send(`/sessions/${encodeURIComponent(sessionId)}/recovery-code`, {}, 'POST', deviceToken);
}

/** POST /api/v1/sessions/recover —— 恢复码换回会话（旧码立即失效） */
export async function recoverSession(recoveryCode: string, deviceToken: string): Promise<{
  session: ServerSession;
  deviceToken: string;
}> {
  return send('/sessions/recover', { recoveryCode, deviceToken });
}
