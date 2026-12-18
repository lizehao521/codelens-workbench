/** Judge 控制器的会话归属与深判 baseUrl 守卫（从 judge.controller 抽出，避免顶破行数棘轮）。 */

import type { Request } from 'express';
import type { JudgeService } from '../services/judge/judge.service.js';
import type { SessionRepository } from '../services/memory/session.repository.js';
import { assertSessionOwned, ownedSessionIds } from '../services/memory/session-access.js';
import { AppError } from '../utils/errors.js';
import { inspectUrl } from '../utils/ssrf-guard.js';

export type { SessionRepository } from '../services/memory/session.repository.js';

/** run 所属会话必须属于当前设备令牌；未注入 sessions 仓储时保持既有单测直构行为。 */
export function assertRunOwned(sessions: SessionRepository | undefined, runSessionId: string, req: Request): void {
  if (sessions) assertSessionOwned(sessions.get(runSessionId), req);
}

/** 未指定 sessionId 时只列举本设备名下会话的判决；指定时先校验归属。 */
export function listRunsScoped(
  judge: JudgeService,
  sessions: SessionRepository | undefined,
  req: Request,
  sessionId: string | undefined,
  limit: number,
) {
  if (!sessions) return judge.repository.listRuns({ sessionId, limit });
  if (sessionId) {
    assertSessionOwned(sessions.get(sessionId), req);
    return judge.repository.listRuns({ sessionId, limit });
  }
  return judge.repository.listRuns({ sessionIds: ownedSessionIds(sessions, req), limit });
}

/** 客户端自带 baseUrl 必须是合法 http(s) 且不带内嵌凭据。 */
export function assertDeepBaseUrl(baseUrl: string | undefined): void {
  if (!baseUrl) return;
  const verdict = inspectUrl(baseUrl, { allowInsecure: true });
  if (!verdict.ok) {
    throw new AppError('JUDGE_DEEP_BAD_BASEURL', verdict.message ?? 'deep-judge 的 baseUrl 不合法', 400);
  }
}
