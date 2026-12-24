/**
 * Sessions controller: CRUD + recovery codes + cross-browser recovery (AC-05).
 * The recovery code is returned in plaintext EXACTLY once (on create / regenerate).
 */

import type { Request, Response } from 'express';
import { AppError } from '../utils/errors.js';
import type { SessionRepository, SessionRow } from '../services/memory/session.repository.js'; import type { MessageRepository } from '../services/memory/message.repository.js';
import type { ToolCallRepository } from '../services/memory/tool-call.repository.js'; import type { ApprovalRepository } from '../services/memory/approval.repository.js';
import type { ChannelRouter } from '../services/agent/channel-router.service.js';
import type { RecoveryService } from '../services/recovery.service.js';
import { generateRecoveryCode, recoveryCodeHash } from '../services/recovery.service.js';
import { randomBytes } from 'node:crypto';
import { sha256Hex } from '../utils/hash.js';
import { assertSessionOwned } from '../services/memory/session-access.js';
import { exportFilename, renderSessionMarkdown } from '../services/export/markdown-export.service.js';
import { CreateSessionSchema, PatchSessionSchema, RecoverSessionSchema, SessionIdParamSchema, SessionListQuerySchema } from '../validators/session.schema.js';

function publicSession(row: SessionRow) {
  return {
    id: row.id,
    title: row.title,
    provider: row.provider,
    model: row.model,
    channelMode: row.channel_mode,
    degraded: row.degraded === 1,
    messageCount: row.message_count,
    totalTokens: row.total_tokens,
    thinkingLevel: row.thinking_level,
    project: row.project,
    summary: row.summary ? safeParseSummary(row.summary) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** 摘要列是 JSON 文本（{ at, text }）；坏 JSON 降级为原文，绝不 500。 */
function safeParseSummary(value: string | null): { at: number; text: string } | string | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    if (parsed && typeof parsed === 'object' && typeof parsed.text === 'string') return parsed;
    return value;
  } catch {
    return value;
  }
}

/**
 * 设备令牌格式白名单：`dt_` 前缀 + 16..64 位十六进制（create() 签发 24 位、
 * recover() 签发 32 位，均在此范围）。BUG-8 方案 B 在 create() 复用请求头
 * 令牌前先过此校验，避免把任意杂串（如 "undefined"/"null"）绑定为设备令牌。
 */
const DEVICE_TOKEN_RE = /^dt_[0-9a-f]{16,64}$/;

/** 损坏的 JSON 字段返回 null 而非抛出，避免整条会话详情 500（AUDIT-017）。 */
function safeParseJson(value: string | null): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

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
    const deviceHeader = req.header('X-Device-Token');
    // AUDIT-018 fail-closed：无设备标识时不返回任何会话，否则列表越权泄露他人会话。
    if (!deviceHeader) {
      res.json({ items: [], total: 0, limit: parsed.data.limit, offset: parsed.data.offset, hasMore: false });
      return;
    }
    const deviceTokenHash = sha256Hex(deviceHeader);
    const { items, total } = this.sessions.list(parsed.data.limit, parsed.data.offset, deviceTokenHash, parsed.data.project ?? null);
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
    const deviceHeader = req.header('X-Device-Token');
    if (!deviceHeader) {
      res.json({ items: [] });
      return;
    }
    // R38-C2：LIMIT 只收整数（小数 → datatype mismatch → 被检索降级吞成空数组）→ 截断；非正回落 10。
    const rawLimit = Number(req.query.limit ?? 10);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(20, Math.max(1, Math.trunc(rawLimit))) : 10;
    const items = this.sessions.search(q, sha256Hex(deviceHeader), limit);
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
    // BUG-8（Round 4 回归，方案 B）：请求头携带有效旧设备令牌时复用而非新签发。
    // 一台设备（同浏览器）多会话共享同一令牌——GET /sessions 按令牌哈希聚合，
    // 若每次 create() 都轮换令牌，列表只剩「当前令牌归属」的会话（方案 A 时期
    // 实测只剩 1 个）。无令牌 / 格式非法 = 新设备首次创建，仍走新签发。
    // 复用不引入越权：新会话绑定的仍是调用方自己令牌的哈希，他人无法借此触达
    // 既有会话；fail-closed 的 assertOwned 口径（AUDIT-018/D22）不受影响。
    const presented = (req.header('X-Device-Token') ?? '').trim();
    const deviceToken = DEVICE_TOKEN_RE.test(presented)
      ? presented
      // NEW15 P-11：设备令牌是**可转让凭证**（按哈希过滤/鉴权会话），必须来自 CSPRNG。
        // Math.random 是 PRNG（内部状态可由少量输出反推），且仓库其它 ID 一律 randomUUID——
        // 这里曾是唯一的例外。12 字节 = 24 hex，长度与旧格式完全一致（dt_ + 24 hex）。
        : `dt_${randomBytes(12).toString('hex')}`;
    const recoveryCode = generateRecoveryCode();
    const session = this.sessions.create({
      provider: parsed.data.provider,
      model: parsed.data.model,
      title: parsed.data.title,
      deviceTokenHash: sha256Hex(deviceToken),
      recoveryCodeHash: recoveryCodeHash(recoveryCode, ''), // placeholder; re-hashed below with the real id
    });
    // The hash is salted with the session id, so it must be computed after insert.
    this.sessions.setRecoveryCode(session.id, recoveryCodeHash(recoveryCode, session.id));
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
    const messages = this.messages.listBySession(session.id).map((row) => ({
      id: row.id,
      seq: row.seq,
      role: row.role,
      content: row.content, reasoningContent: row.reasoning_content,
      segments: safeParseJson(row.segments_json),
      tokens: row.tokens,
      isSummary: row.is_summary === 1,
      createdAt: row.created_at,
    }));
    const toolCalls = this.toolCalls.listBySession(session.id).map((row) => ({
      id: row.id,
      callId: row.call_id,
      // message_id 即「segments 含该 tool 段的 assistant 消息」——前端回看时按它
      // 把审计行挂回消息（P1-6）；删消息时 ON DELETE SET NULL，为空即无所属消息。
      messageId: row.message_id,
      toolName: row.tool_name,
      displayName: row.display_name,
      category: row.category,
      source: row.source,
      risk: row.risk,
      approvalMode: row.approval_mode,
      channel: row.channel,
      iteration: row.iteration,
      arguments: safeParseJson(row.args_json),
      argsRepairedFrom: row.args_repaired_from,
      status: row.status,
      resultSummary: row.result_summary,
      resultRef: row.result_ref,
      durationMs: row.duration_ms,
      truncated: row.truncated === 1,
      startedAt: row.started_at,
      endedAt: row.ended_at,
      errorKind: row.error_kind,
      errorMessage: row.error_msg,
    }));
    const approvals = this.approvals.listBySession(session.id).map((row) => ({
      id: row.id,
      toolCallId: row.tool_call_id,
      toolName: row.tool_name,
      status: row.status,
      decision: row.decision,
      decidedAt: row.decided_at,
    }));
    // AUDIT-028 投影：精确 token 用量（messages.usage_json 聚合），与 total_tokens 估值并存。
    const usage = this.messages.usageBySession(session.id);
    res.json({
      session: publicSession(session),
      messages,
      toolCalls,
      approvals,
      usage: {
        promptTokens: usage.promptTokens,
        completionTokens: usage.completionTokens,
        totalTokens: usage.promptTokens + usage.completionTokens,
      },
    });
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
    if (!parsed.success) throw new AppError('VALIDATION_ERROR', '至少提供一个字段：title / provider / model', 400);
    const session = this.sessions.get(params.data.id);
    if (!session) throw new AppError('SESSION_NOT_FOUND', '会话不存在或已被删除', 404);
    this.assertOwned(session, req);
    const updated = this.sessions.patch(params.data.id, parsed.data);
    if (!updated) throw new AppError('SESSION_NOT_FOUND', '会话不存在或已被删除', 404);
    if (parsed.data.model !== undefined) {
      // 换 model 后旧的 degraded 标记不再代表新模型的通道状态：清掉，
      // 由下一次 run 的 channel decision 重新探测并写回（能力缓存按
      // (provider, model) key，换 model 本身就会走新 key，无需额外失效）。
      this.sessions.setDegraded(session.id, false);
    }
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