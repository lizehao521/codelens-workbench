/**
 * Sessions controller: HTTP 适配层（CRUD + 恢复码 + 跨浏览器恢复，AC-05）。
 * 批次 3.2 / F-17：纯 DTO 映射下沉至 services/session/session.mapper.ts，
 * 设备令牌签发与详情组装下沉至 services/session/session.service.ts；5 参构造签名不变。
 * 恢复码明文仅在 create / regenerate 时返回一次。
 */

import type { Request, Response } from 'express';
import { AppError } from '../utils/errors.js';
import type { SessionRepository, SessionRow } from '../repositories/session.repository.js';
import type { MessageRepository } from '../repositories/message.repository.js';
import type { ToolCallRepository } from '../repositories/tool-call.repository.js';
import type { ApprovalRepository } from '../repositories/approval.repository.js';
import type { RecoveryService } from '../services/recovery.service.js';
import { assertSessionOwned, deviceTokenHashesOf } from '../services/memory/session-access.js';
import { exportFilename, renderSessionMarkdown } from '../services/export/markdown-export.service.js';
import { CreateSessionSchema, PatchSessionSchema, RecoverSessionSchema, SessionIdParamSchema, SessionListQuerySchema } from '../validators/session.schema.js';
import { PATCH_SESSION_FIELDS } from '../types/contracts/session.js';
import { publicSession } from '../services/session/session.mapper.js';
import { buildSessionDetail, createSessionForDevice } from '../services/session/session.service.js';

export class SessionsController {
  constructor(
    private readonly sessions: SessionRepository,
    private readonly messages: MessageRepository,
    private readonly toolCalls: ToolCallRepository,
    private readonly approvals: ApprovalRepository,
    private readonly recovery: RecoveryService,
  ) {}

  list(req: Request, res: Response): void {
    const parsed = SessionListQuerySchema.safeParse(req.query);
    if (!parsed.success) throw new AppError('VALIDATION_ERROR', '分页参数不合法', 400);
    const hashes = deviceTokenHashesOf(req);
    // AUDIT-018 fail-closed：无有效设备标识时不返回任何会话，否则列表越权泄露他人会话。
    if (hashes.length === 0) {
      res.json({ items: [], total: 0, limit: parsed.data.limit, offset: parsed.data.offset, hasMore: false });
      return;
    }
    const { items, total } = this.sessions.listByDeviceTokenHashes(
      parsed.data.limit, parsed.data.offset, hashes, parsed.data.project ?? null,
    );
    res.json({
      items: items.map(publicSession),
      total,
      limit: parsed.data.limit,
      offset: parsed.data.offset,
      hasMore: parsed.data.offset + items.length < total,
    });
  }

  /**
   * 片4 跨会话检索：GET /api/v1/sessions/search?q=...
   * 设备作用域（fail-closed：无令牌返回空）；摘要命中优先于正文命中。
   * 检索失败/无命中返回空数组——检索是增强项，绝不阻断。
   */
  search(req: Request, res: Response): void {
    const q = String(req.query.q ?? '').trim();
    if (!q) {
      res.json({ items: [] });
      return;
    }
    const hashes = deviceTokenHashesOf(req);
    if (hashes.length === 0) {
      res.json({ items: [] });
      return;
    }
    // R38-C2：LIMIT 只收整数（小数 → datatype mismatch → 被检索降级吞成空数组）→ 截断；非正回落 10。
    const rawLimit = Number(req.query.limit ?? 10);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(20, Math.max(1, Math.trunc(rawLimit))) : 10;
    const items = this.sessions.search(q, hashes, limit);
    res.json({ items });
  }

  /**
   * 片4 手动摘要：POST /api/v1/sessions/:id/summary
   * 规则式重生成（零 LLM 成本）；已有摘要时覆盖。与 detail/patch 同构的设备归属校验。
   */
  refreshSummary(req: Request, res: Response): void {
    const params = SessionIdParamSchema.safeParse(req.params);
    if (!params.success) throw new AppError('VALIDATION_ERROR', 'sessionId 不合法', 400);
    const session = this.sessions.get(params.data.id);
    if (!session) throw new AppError('SESSION_NOT_FOUND', '会话不存在或已被删除', 404);
    this.assertOwned(session, req);
    this.sessions.maybeUpdateSummary(params.data.id, 1, true); // everyN=1 + force：手动触发不受阈值限制，如实覆盖旧摘要
    const updated = this.sessions.get(params.data.id);
    res.json({ summary: updated?.summary ?? null });
  }

  create(req: Request, res: Response): void {
    const parsed = CreateSessionSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError('VALIDATION_ERROR', 'provider/model 必填', 400);
    const presented = (req.header('X-Device-Token') ?? '').trim();
    const { session, recoveryCode, deviceToken } = createSessionForDevice(this.sessions, parsed.data, presented);
    res.status(201).json({ session: publicSession(session), recoveryCode, deviceToken });
  }

  recover(req: Request, res: Response): void {
    const parsed = RecoverSessionSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError('VALIDATION_ERROR', '恢复码格式不合法（8 位，不含 0/O/1/I）', 400);
    const { sessionId, deviceToken } = this.recovery.recover(parsed.data.recoveryCode, parsed.data.deviceToken);
    const session = this.sessions.get(sessionId);
    if (!session) throw new AppError('SESSION_NOT_FOUND', '会话不存在或已被删除', 404);
    res.json({ session: publicSession(session), deviceToken });
  }

  regenerateRecoveryCode(req: Request, res: Response): void {
    const params = SessionIdParamSchema.safeParse(req.params);
    if (!params.success) throw new AppError('VALIDATION_ERROR', 'sessionId 不合法', 400);
    // A42-1：重生恢复码会把新码明文回给调用方，是接管会话的高危操作，必须与
    // detail/patch/remove 同构做设备归属校验。此前漏掉 assertOwned——知道 UUID
    // 但无设备令牌者可重生并劫持会话（RecoveryService.regenerate 自身无鉴权）。
    const session = this.sessions.get(params.data.id);
    if (!session) throw new AppError('SESSION_NOT_FOUND', '会话不存在或已被删除', 404);
    this.assertOwned(session, req);
    const recoveryCode = this.recovery.regenerate(params.data.id);
    res.json({ recoveryCode, expiresNote: '旧恢复码已立即失效' });
  }

  /** AUDIT-018 / D22：会话必须绑定设备令牌且同源设备才能访问；空哈希需恢复码认领。 */
  private assertOwned(session: SessionRow, req: Request): void {
    assertSessionOwned(session, req);
  }

  detail(req: Request, res: Response): void {
    const params = SessionIdParamSchema.safeParse(req.params);
    if (!params.success) throw new AppError('VALIDATION_ERROR', 'sessionId 不合法', 400);
    const session = this.sessions.get(params.data.id);
    if (!session) throw new AppError('SESSION_NOT_FOUND', '会话不存在或已被删除', 404);
    this.assertOwned(session, req);
    res.json(buildSessionDetail(this.messages, this.toolCalls, this.approvals, session));
  }

  /** AUDIT-028 对账端点：只读，返回精确 token 用量总量 + 按消息明细。 */
  usage(req: Request, res: Response): void {
    const params = SessionIdParamSchema.safeParse(req.params);
    if (!params.success) throw new AppError('VALIDATION_ERROR', 'sessionId 不合法', 400);
    const session = this.sessions.get(params.data.id);
    if (!session) throw new AppError('SESSION_NOT_FOUND', '会话不存在或已被删除', 404);
    this.assertOwned(session, req);
    const usage = this.messages.usageBySession(session.id);
    res.json({
      sessionId: session.id,
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      totalTokens: usage.promptTokens + usage.completionTokens,
      byMessage: usage.byMessage,
    });
  }

  /**
   * P1-2 执行记录导出：GET /api/v1/sessions/:id/export.md
   * 把该会话的消息时间线 + 工具调用审计导出为结构化 Markdown 附件下载。
   * 与 detail 同源的设备归属校验（AUDIT-018）；渲染安全（反引号注入 / 截断 /
   * 文件名注入 / 坏 JSON 容错）全部收敛在 markdown-export.service。
   */
  exportMarkdown(req: Request, res: Response): void {
    const params = SessionIdParamSchema.safeParse(req.params);
    if (!params.success) throw new AppError('VALIDATION_ERROR', 'sessionId 不合法', 400);
    const session = this.sessions.get(params.data.id);
    if (!session) throw new AppError('SESSION_NOT_FOUND', '会话不存在或已被删除', 404);
    this.assertOwned(session, req);
    const messages = this.messages.listBySession(session.id);
    const toolCalls = this.toolCalls.listBySession(session.id);
    const doc = renderSessionMarkdown({ session, messages, toolCalls });
    const filename = exportFilename(session);
    // RFC 5987 双份文件名：ASCII 回退 + UTF-8 编码，防止中文标题乱码/注入。
    const asciiFallback = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
    // RFC 5987 ext-value：encodeURIComponent 不转义 ' ( ) * !，其中 ' 是分隔符，必须补转义。
    const rfc5987 = encodeURIComponent(filename).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    res
      .status(200)
      .setHeader('Content-Type', 'text/markdown; charset=utf-8')
      .setHeader(
        'Content-Disposition',
        `attachment; filename="${asciiFallback}"; filename*=UTF-8''${rfc5987}`,
      )
      .send(doc);
  }

  patch(req: Request, res: Response): void {
    const params = SessionIdParamSchema.safeParse(req.params);
    if (!params.success) throw new AppError('VALIDATION_ERROR', 'sessionId 不合法', 400);
    const parsed = PatchSessionSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError('VALIDATION_ERROR', `至少提供一个字段：${PATCH_SESSION_FIELDS.join(' / ')}`, 400);
    const session = this.sessions.get(params.data.id);
    if (!session) throw new AppError('SESSION_NOT_FOUND', '会话不存在或已被删除', 404);
    this.assertOwned(session, req);
    const updated = this.sessions.patch(params.data.id, parsed.data);
    if (!updated) throw new AppError('SESSION_NOT_FOUND', '会话不存在或已被删除', 404);
    // model 变更时 degraded 复位已并入 repository.patch 的同一条 UPDATE（单写原子），
    // updated 即复位后的行，响应自然一致。
    res.json({ session: publicSession(updated) });
  }

  remove(req: Request, res: Response): void {
    const params = SessionIdParamSchema.safeParse(req.params);
    if (!params.success) throw new AppError('VALIDATION_ERROR', 'sessionId 不合法', 400);
    const session = this.sessions.get(params.data.id);
    if (!session) throw new AppError('SESSION_NOT_FOUND', '会话不存在或已被删除', 404);
    this.assertOwned(session, req);
    this.sessions.remove(params.data.id);
    res.status(204).end();
  }
}
/*
 * ── 测试运行备注（RSI 审查 NEW15 / P-11：设备令牌的随机源）──────────────────
 * 测试目的：
 *   1. `create()` 返回的 `deviceToken` 形如 `dt_` + 24 hex（与旧格式等长，客户端无需迁移）；
 *   2. 它是**凭证级**随机：同一毫秒内连续创建两次，令牌必须不同（旧实现把 Date.now()
 *      混进哈希，同毫秒仍可能撞，但更重要的是缺陷在随机源而非碰撞概率）；
 *   3. 归属校验仍按 sha256(deviceToken) 过滤（data-plane-access 的 A/B 设备隔离）。
 * 运行方式（仓库根）：
 *   cd server && node node_modules/vitest/vitest.mjs run \
 *     tests/recovery.service.test.ts tests/data-plane-access.test.ts
 * 预期结果：全绿；`first.deviceToken` 匹配 `/^dt_[0-9a-f]{24}$/`。
 * 反证：把随机源改回 `sha256Hex(`${Date.now()}:${Math.random()}`).slice(0, 24)`，
 *       行为上仍能通过现有断言 —— 说明「随机源强度」这条**当前没有用例能杀**（P-11 备注）。
 *       若要补，最小用例是：stub `Math.random` 为常量后连续创建两次，令牌仍必须不同。
 */
