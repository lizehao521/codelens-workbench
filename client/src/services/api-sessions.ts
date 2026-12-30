// 会话端点（自 api.ts 拆出；公开导出面不变）
import type { SessionDetail, SessionListResponse, ServerSession } from '../types';
import type { PatchSessionInput } from '@contracts/session';
import { get, request, send, withQuery } from './api-http';

/** GET /api/v1/sessions —— 列表（带 X-Device-Token 时只返回本设备会话）
 * 片4：project 过滤（按归档分组拉取）。 */
export async function listSessions(deviceToken?: string | null, project?: string | null): Promise<SessionListResponse> {
  return get<SessionListResponse>(withQuery('/sessions', { limit: 100, project: project || undefined }), { deviceToken });
}

/** F-10：单次请求透传本设备全部已知令牌（X-Device-Tokens）；>100 会话有界分页补齐（offset<1000）。 */
export async function listSessionsForTokens(tokens: readonly string[], project?: string): Promise<SessionListResponse> {
  const items = new Map<string, ServerSession>();
  let offset = 0;
  let hasMore = true;
  let first: SessionListResponse | undefined;
  while (hasMore && offset < 1000) {
    const page = await get<SessionListResponse>(
      withQuery('/sessions', { limit: 100, offset: offset || undefined, project: project || undefined }),
      { deviceTokens: tokens },
    );
    first ??= page;
    for (const s of page.items) items.set(s.id, s);
    offset += page.items.length || 100;
    hasMore = page.hasMore && page.items.length > 0;
  }
  return { ...(first ?? { total: 0, limit: 100, offset: 0, hasMore: false }), items: [...items.values()], hasMore };
}

/** 片4 跨会话检索：GET /api/v1/sessions/search?q=...（设备作用域，摘要命中优先）。 */
export async function searchSessions(query: string, deviceToken?: string | null): Promise<{
  items: Array<{ sessionId: string; title: string; project: string; updatedAt: number; source: 'summary' | 'message'; snippet: string }>;
}> {
  return get(`/sessions/search?q=${encodeURIComponent(query)}`, { deviceToken });
}

/** 片4 手动摘要刷新（规则式重生成，覆盖旧摘要）。 */
export async function refreshSessionSummary(sessionId: string, deviceToken?: string | null): Promise<{ summary: unknown }> {
  return send(`/sessions/${encodeURIComponent(sessionId)}/summary`, {}, 'POST', deviceToken);
}

/** POST /api/v1/sessions —— 创建；recoveryCode 只此一次明文。
 * deviceToken：携带现有设备令牌时服务端复用同一令牌（BUG-8 方案 B），
 * 新会话与既有会话共享令牌，列表聚合可见；缺省时服务端新签发。 */
export async function createSession(input: { provider: string; model: string; title?: string }, deviceToken?: string | null):
  Promise<{ session: ServerSession; recoveryCode: string; deviceToken: string }> {
  return send('/sessions', input, 'POST', deviceToken);
}

/** GET /api/v1/sessions/:id —— 详情（消息 + 工具调用 + 审批） */
export async function getSessionDetail(
  sessionId: string,
  deviceToken?: string | null,
): Promise<SessionDetail> {
  return get<SessionDetail>(`/sessions/${encodeURIComponent(sessionId)}`, { deviceToken });
}

/** PATCH /api/v1/sessions/:id —— 重命名 / 改模型 / 改归档分组（字段集由契约 PatchSessionInput 定义） */
export async function patchSession(
  sessionId: string,
  patch: PatchSessionInput,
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

/** GET /api/v1/sessions/:id/export.md —— 会话执行记录导出为 Markdown（text/markdown，非 JSON） */
export async function exportSessionMarkdown(
  sessionId: string,
  deviceToken?: string | null,
): Promise<string> {
  return request<string>(`/sessions/${encodeURIComponent(sessionId)}/export.md`, {
    method: 'GET',
    deviceToken,
    responseType: 'text',
  });
}

/** 单条消息的 token 用量明细（与 GET /api/v1/sessions/:id/usage 的 byMessage 对齐） */
export interface SessionUsageByMessage {
  id: string;
  seq: number;
  role: string;
  promptTokens: number;
  completionTokens: number;
}

/** 会话 token 用量对账视图：总量 + 按消息明细 */
export interface SessionUsage {
  sessionId: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  byMessage: SessionUsageByMessage[];
}

/** GET /api/v1/sessions/:id/usage —— token 用量对账（只读，精确统计） */
export async function getSessionUsage(sessionId: string, deviceToken?: string | null): Promise<SessionUsage> {
  return get<SessionUsage>(`/sessions/${encodeURIComponent(sessionId)}/usage`, { deviceToken });
}
