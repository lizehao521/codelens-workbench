/**
 * Artifacts controller — P1-6 artifacts 面板的 HTTP 视图（只读）。
 *
 * 两个端点：
 *  - GET /api/v1/sessions/:sessionId/artifacts          → { artifacts: [...] } 元数据列表
 *  - GET /api/v1/sessions/:sessionId/artifacts/:id      → 单条 artifact 元数据 + 正文
 *
 * 权限：与 sessions.detail 同一套规矩（AUDIT-018 / D22）——会话必须绑定设备令牌
 * 且请求带匹配的 X-Device-Token，否则 403；历史空哈希（未认领）会话同样 403，
 * 需先走恢复码认领（不再匿名放行）。
 *
 * 错误映射：
 *  - 会话不存在            → 404 SESSION_NOT_FOUND
 *  - 越权                  → 403 SESSION_ACCESS_DENIED
 *  - artifact 不存在/无文件 → 404 ARTIFACT_NOT_FOUND
 *  - 路径逃逸              → 400 ARTIFACT_PATH_ESCAPE
 *  - 超大                  → 413 ARTIFACT_TOO_LARGE
 *  - 分页参数非法          → 400 VALIDATION_ERROR
 *
 * 分页（R29-C2 · D-01）：`GET /sessions/:sessionId/artifacts` 支持可选 `limit` / `offset`。
 *  - 默认 `limit=ARTIFACT_LIST_LIMIT_DEFAULT(200)`、`offset=0`（默认值即契约：>200 条时截断，
 *    响应带 `total` / `hasMore`，调用方据此翻页；旧响应字段 `sessionId` / `artifacts` 原样保留，
 *    属**响应契约的向后兼容扩展**：只加字段，不改既有字段语义）；
 *  - `limit` 取 [1, 500]，`offset` 取 ≥0，越界/非整数 → 400 VALIDATION_ERROR（fail-closed，不静默纠正）。
 */

import type { Request, Response } from 'express';
import { AppError, ErrorCode } from '../utils/errors.js';
import type { SessionRepository, SessionRow } from '../services/memory/session.repository.js';
import { assertSessionOwned } from '../services/memory/session-access.js';
import {
  ArtifactNotFoundError,
  ArtifactPathEscapeError,
  ArtifactService,
  ArtifactTooLargeError,
} from '../services/artifacts/artifact.service.js';
import { ArtifactIdParamSchema, ArtifactSessionParamSchema } from '../validators/artifact.schema.js';

/** R29-C2（D-01）：默认 limit（缺省即契约，>200 条时截断并给出 total/hasMore）。 */
export const ARTIFACT_LIST_LIMIT_DEFAULT = 200;
/** R29-C2（D-01）：limit 上限（单页最多 500 条元数据）。 */
export const ARTIFACT_LIST_LIMIT_MAX = 500;

/** 读一个 query 整数：缺失 → undefined；非数字串/非整数 → NaN（由调用方报 400）。 */
function readIntQuery(raw: unknown): number | undefined {
  if (raw === undefined) return undefined;
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value === 'number') return Number.isInteger(value) ? value : Number.NaN;
  if (typeof value !== 'string') return Number.NaN;
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return Number.NaN;
  return Number(trimmed);
}

export class ArtifactsController {
  constructor(
    private readonly sessions: SessionRepository,
    private readonly artifacts: ArtifactService,
  ) {}
  /** AUDIT-018 / D22 口径与 SessionsController 一致：空哈希需恢复码认领。 */
  private assertOwned(session: SessionRow, req: Request): void {
    assertSessionOwned(session, req);
  }

  private loadSession(req: Request): SessionRow {
    const params = ArtifactSessionParamSchema.safeParse(req.params);
    if (!params.success) throw new AppError('VALIDATION_ERROR', 'sessionId 不合法', 400);
    const session = this.sessions.get(params.data.sessionId);
    if (!session) throw new AppError('SESSION_NOT_FOUND', '会话不存在或已被删除', 404);
    this.assertOwned(session, req);
    return session;
  }

  /**
   * GET /sessions/:sessionId/artifacts — 元数据列表（新的在后，按时间线）。
   *
   * R29-C2（D-01）：可选分页（limit/offset）。响应在既有 `sessionId` / `artifacts` 之上
   * 追加 `total` / `limit` / `offset` / `hasMore`（只加字段，不改既有字段语义）。
   */
  list(req: Request, res: Response): void {
    const session = this.loadSession(req);
    const query = (req.query ?? {}) as Record<string, unknown>;
    const limitRaw = readIntQuery(query.limit);
    const offsetRaw = readIntQuery(query.offset);
    if (
      limitRaw !== undefined &&
      (!Number.isInteger(limitRaw) || limitRaw < 1 || limitRaw > ARTIFACT_LIST_LIMIT_MAX)
    ) {
      throw new AppError(
        'VALIDATION_ERROR',
        `limit 必须是 1..${ARTIFACT_LIST_LIMIT_MAX} 的整数`,
        400,
      );
    }
    if (offsetRaw !== undefined && (!Number.isInteger(offsetRaw) || offsetRaw < 0)) {
      throw new AppError('VALIDATION_ERROR', 'offset 必须是非负整数', 400);
    }
    const limit = limitRaw ?? ARTIFACT_LIST_LIMIT_DEFAULT;
    const offset = offsetRaw ?? 0;
    const all = this.artifacts.list(session.id);
    const page = all.slice(offset, offset + limit);
    res.json({
      sessionId: session.id,
      artifacts: page,
      total: all.length,
      limit,
      offset,
      hasMore: offset + page.length < all.length,
    });
  }

  /** GET /sessions/:sessionId/artifacts/:id — 单条 artifact 正文。异步读盘，rejection 交给 next。 */
  async detail(req: Request, res: Response): Promise<void> {
    const params = ArtifactIdParamSchema.safeParse(req.params);
    if (!params.success) throw new AppError('VALIDATION_ERROR', '参数不合法', 400);
    const session = this.loadSession(req);
    const resultId = params.data.id;
    try {
      const artifact = await this.artifacts.get(session.id, resultId);
      res.json({ sessionId: session.id, artifact });
    } catch (err) {
      if (err instanceof ArtifactNotFoundError) {
        throw new AppError(ErrorCode.ARTIFACT_NOT_FOUND, err.message);
      }
      if (err instanceof ArtifactPathEscapeError) {
        throw new AppError(ErrorCode.ARTIFACT_PATH_ESCAPE, err.message);
      }
      if (err instanceof ArtifactTooLargeError) {
        throw new AppError(ErrorCode.ARTIFACT_TOO_LARGE, err.message);
      }
      throw err;
    }
  }
}
