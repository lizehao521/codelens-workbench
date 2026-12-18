/** Session repository: CRUD, device tokens, recovery codes (hash-only, ADR-022). */

import type { Db } from '../../repositories/db.js';
import { newUuid } from '../../utils/hash.js';

export interface SessionRow {
  id: string;
  title: string;
  provider: string;
  model: string;
  channel_mode: string;
  degraded: number;
  message_count: number;
  total_tokens: number;
  device_token_hash: string | null;
  recovery_code_hash: string | null;
  recovery_code_used_at: number | null;
  recovery_failed_count: number;
  recovery_locked_until: number | null;
  summary: string | null;
  thinking_level: number;
  project: string;
  created_at: number;
  updated_at: number;
}

export interface CreateSessionInput {
  provider: string;
  model: string;
  title?: string;
  deviceTokenHash?: string | null;
  recoveryCodeHash?: string | null;
}

/** 单次检索命中片段（片4 知识管理）。 */
export interface SearchHit {
  sessionId: string;
  title: string;
  project: string;
  updatedAt: number;
  /** 命中来源：'summary' = 会话摘要，'message' = 消息正文。 */
  source: 'summary' | 'message';
  snippet: string;
}

export class SessionRepository {
  constructor(private readonly db: Db) {}

  create(input: CreateSessionInput): SessionRow {
    const now = Date.now();
    const row: SessionRow = {
      id: newUuid(),
      title: input.title?.slice(0, 200) || '新会话',
      provider: input.provider,
      model: input.model,
      channel_mode: 'auto',
      degraded: 0,
      message_count: 0,
      total_tokens: 0,
      device_token_hash: input.deviceTokenHash ?? null,
      recovery_code_hash: input.recoveryCodeHash ?? null,
      recovery_code_used_at: null,
      recovery_failed_count: 0,
      recovery_locked_until: null,
      summary: null,
      thinking_level: 1,
      project: '默认',
      created_at: now,
      updated_at: now,
    };
    this.db.run(
      `INSERT INTO sessions
         (id, title, provider, model, channel_mode, degraded, message_count, total_tokens,
          device_token_hash, recovery_code_hash, recovery_code_used_at, recovery_failed_count,
          recovery_locked_until, summary, thinking_level, project, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, 0, 0, ?, ?, NULL, 0, NULL, NULL, 1, '默认', ?, ?)`,
      [
        row.id, row.title, row.provider, row.model, row.channel_mode,
        row.device_token_hash, row.recovery_code_hash, row.created_at, row.updated_at,
      ],
    );
    return row;
  }

  get(id: string): SessionRow | undefined {
    return this.db.get<SessionRow>('SELECT * FROM sessions WHERE id = ?', [id]);
  }

  /**
   * Lists sessions, optionally filtered by device token hash.
   * null token = 内部无过滤（仅 RecoveryService.recover 用于按恢复码全表扫描）；
   * REST 层的设备过滤在 SessionsController.list 强制（AUDIT-018 fail-closed）。
   */
  list(limit: number, offset: number, deviceTokenHash?: string | null, project?: string | null): { items: SessionRow[]; total: number } {
    const conditions: string[] = [];
    const params: Array<string | number> = [];
    if (deviceTokenHash) { conditions.push('device_token_hash = ?'); params.push(deviceTokenHash); }
    if (project) { conditions.push('project = ?'); params.push(project); }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const totalRow = this.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM sessions ${where}`, params);
    const items = this.db.all<SessionRow>(
      `SELECT * FROM sessions ${where} ORDER BY updated_at DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );
    return { items, total: totalRow?.n ?? 0 };
  }

  /** 某设备令牌哈希名下的会话 id 列表（只读枚举面过滤用）。 */
  listIdsByDeviceTokenHash(deviceTokenHash: string): string[] {
    return this.db
      .all<{ id: string }>('SELECT id FROM sessions WHERE device_token_hash = ?', [deviceTokenHash])
      .map((row) => row.id);
  }

  patch(id: string, fields: { title?: string; provider?: string; model?: string; thinkingLevel?: number; project?: string }): SessionRow | undefined {
    const sets: string[] = [];
    const params: Array<string | number> = [];
    if (fields.title !== undefined) { sets.push('title = ?'); params.push(fields.title.slice(0, 200)); }
    if (fields.provider !== undefined) { sets.push('provider = ?'); params.push(fields.provider); }
    if (fields.model !== undefined) { sets.push('model = ?'); params.push(fields.model); }
    if (fields.thinkingLevel !== undefined) {
      if (fields.thinkingLevel < 0 || fields.thinkingLevel > 3) {
        throw new Error('thinkingLevel 必须在 0-3 之间');
      }
      sets.push('thinking_level = ?'); params.push(fields.thinkingLevel);
    }
    if (fields.project !== undefined) {
      const p = fields.project.trim().slice(0, 64) || '默认';
      sets.push('project = ?'); params.push(p);
    }
    if (sets.length === 0) return this.get(id);
    sets.push('updated_at = ?');
    params.push(Date.now(), id);
    this.db.run(`UPDATE sessions SET ${sets.join(', ')} WHERE id = ?`, params);
    return this.get(id);
  }

  /** Deletes the session row; CASCADE removes messages / tool_calls / results / approvals. */
  remove(id: string): boolean {
    return this.db.run('DELETE FROM sessions WHERE id = ?', [id]).changes === 1;
  }

  /** Generates and sets a title based on the first user message (max 50 chars). */
  generateTitleFromFirstMessage(id: string): void {
    const session = this.get(id);
    if (!session || session.title !== '新会话') return; // Only generate if still default title
    const firstUserMsg = this.db.get<{ content: string }>(
      'SELECT content FROM messages WHERE session_id = ? AND role = ? ORDER BY seq ASC LIMIT 1',
      [id, 'user'],
    );
    if (!firstUserMsg?.content) return;
    // Take first 50 characters, strip newlines
    const title = firstUserMsg.content.replace(/\n/g, ' ').slice(0, 50);
    if (title.trim()) {
      this.patch(id, { title: title.trim() });
    }
  }

  bumpCounters(id: string, messageCountDelta: number, tokensDelta: number): void {
    this.db.run(
      `UPDATE sessions
          SET message_count = message_count + ?, total_tokens = total_tokens + ?, updated_at = ?
        WHERE id = ?`,
      [messageCountDelta, tokensDelta, Date.now(), id],
    );
  }

  setDegraded(id: string, degraded: boolean): void {
    this.db.run('UPDATE sessions SET degraded = ?, updated_at = ? WHERE id = ?', [
      degraded ? 1 : 0, Date.now(), id,
    ]);
  }

  setSummary(id: string, summaryJson: string): void {
    this.db.run('UPDATE sessions SET summary = ?, updated_at = ? WHERE id = ?', [
      summaryJson, Date.now(), id,
    ]);
  }

  getSummary(id: string): string | null {
    return this.get(id)?.summary ?? null;
  }

  // ── recovery-code lifecycle (AC-05) ────────────────────────────────────────

  setRecoveryCode(id: string, codeHash: string): void {
    this.db.run(
      `UPDATE sessions
          SET recovery_code_hash = ?, recovery_code_used_at = NULL,
              recovery_failed_count = 0, recovery_locked_until = NULL, updated_at = ?
        WHERE id = ?`,
      [codeHash, Date.now(), id],
    );
  }

  /** Marks the code consumed; returns false when it was already used (race-safe). */
  consumeRecoveryCode(id: string): boolean {
    return this.db.run(
      'UPDATE sessions SET recovery_code_used_at = ?, recovery_failed_count = 0 WHERE id = ? AND recovery_code_used_at IS NULL',
      [Date.now(), id],
    ).changes === 1;
  }

  registerRecoveryFailure(id: string, lockedUntil: number | null): void {
    this.db.run(
      `UPDATE sessions
          SET recovery_failed_count = recovery_failed_count + 1,
              recovery_locked_until = COALESCE(?, recovery_locked_until), updated_at = ?
        WHERE id = ?`,
      [lockedUntil, Date.now(), id],
    );
  }

  rebindDevice(id: string, deviceTokenHash: string): void {
    this.db.run('UPDATE sessions SET device_token_hash = ?, updated_at = ? WHERE id = ?', [
      deviceTokenHash, Date.now(), id,
    ]);
  }

  // ── 片4 知识管理：跨会话检索 + 自动摘要 ────────────────────────────────────

  /**
   * 跨会话检索（设备作用域）：在本人会话的 summary 与 assistant/user 正文里做 LIKE 匹配。
   * 摘要命中优先于正文命中（知识沉淀的结论比流水账更值得召回）；同会话只取最佳片段。
   * 失败/空结果返回空数组，绝不抛错（检索是增强项，不是链路依赖）。
   */
  search(query: string, deviceTokenHash: string | null, limit = 10): SearchHit[] {
    const q = query.trim();
    if (!q || !deviceTokenHash) return [];
    // 转义 LIKE 通配符 + ESCAPE 字符本身（红蓝对抗 FIX：[%_\\] 三字符）。
    const like = `%${q.replace(/[%_\\]/g, (m) => '\\' + m)}%`;
    try {
      const rows = this.db.all<{
        session_id: string; title: string; project: string; updated_at: number;
        source: 'summary' | 'message'; snippet: string; rank: number;
      }>(`
        SELECT s.id AS session_id, s.title, s.project, s.updated_at,
               'summary' AS source, SUBSTR(s.summary, MAX(1, INSTR(s.summary, ?) - 40), 160) AS snippet,
               0 AS rank
          FROM sessions s
         WHERE s.device_token_hash = ? AND s.summary IS NOT NULL AND s.summary LIKE ? ESCAPE '\\'
          UNION ALL
        SELECT m.session_id, s.title, s.project, s.updated_at,
               'message' AS source,
               SUBSTR(m.content, MAX(1, INSTR(m.content, ?) - 40), 160) AS snippet,
               1 AS rank
          FROM messages m JOIN sessions s ON s.id = m.session_id
         WHERE s.device_token_hash = ? AND m.role IN ('user', 'assistant') AND m.content LIKE ? ESCAPE '\\'
         ORDER BY rank, s.updated_at DESC
         LIMIT ?`,
        // 7 占位符 ↔ 7 参数（红蓝对抗 FIX：INSTR 收原始词 q 定位片段，LIKE 收转义模式 like）。
        [q, deviceTokenHash, like, q, deviceTokenHash, like, limit],
      );
      // 同会话去重：摘要命中优先保留；无摘要命中的会话保留其最佳正文片段。
      const seen = new Set<string>();
      const hits: SearchHit[] = [];
      for (const row of rows) {
          if (seen.has(row.session_id)) continue;
          seen.add(row.session_id);
          hits.push({
            sessionId: row.session_id,
            title: row.title,
            project: row.project,
            updatedAt: row.updated_at,
            source: row.source,
            snippet: row.snippet,
          });
        }
        return hits;
    } catch (err) {
      // 蓝方审查 FIX：降级留痕——预期内空结果与编程错误必须可区分（否则检索瘫痪无人知晓）。
      console.warn('[search] 检索失败（降级为空）:', err instanceof Error ? err.message : String(err));
      return [];
    }
  }

  /**
   * 规则式自动摘要（片4，成本敏感路径）：零 LLM 调用——从会话末尾的 assistant 结论
   * 与用户提问各取若干条拼成「要点回顾」。首次生成阈值触发（每 everyN 条消息），
   * 之后记录摘要生成时的 message 水位，此后每新增 everyN 条消息自动重生成一次
   * （覆盖写旧摘要，保持摘要不过时）。任何失败静默跳过（不阻断主链路），
   * 摘要缺失时检索退化为正文匹配。
   * force=true（手动刷新端点）：绕过水位守卫与阈值，如实覆盖重生成
   * （红蓝对抗 FIX：此前 refreshSummary 声称覆盖但被守卫拦下，诚实边界违反）。
   */
  maybeUpdateSummary(id: string, everyN = 20, force = false): void {
    try {
      const session = this.get(id);
      if (!session) return;
      if (!force) {
        if (session.summary) {
          // 自动路径：记录摘要生成时的 message 水位，此后每新增 everyN 条重生成一次
          //（修复「一锤子生成永不更新」：旧守卫 if (session.summary) return）。
          const watermark = this.summaryWatermark(session.summary);
          if (session.message_count - watermark < everyN) return;
        } else if (session.message_count < everyN) {
          // 无摘要时首次生成仍需达到阈值。
          return;
        }
      }
      const rows = this.db.all<{ role: string; content: string }>(
        `SELECT role, content FROM messages
          WHERE session_id = ? AND role IN ('user', 'assistant') AND content != ''
          ORDER BY seq DESC LIMIT 12`,
        [id],
      );
      if (rows.length === 0) return;
      const questions = rows.filter((r) => r.role === 'user').slice(0, 4).map((r) => r.content.replace(/\s+/g, ' ').slice(0, 80));
      const answers = rows.filter((r) => r.role === 'assistant').slice(0, 6).map((r) => r.content.replace(/\s+/g, ' ').slice(0, 120));
      const parts: string[] = ['## 自动要点回顾'];
      if (questions.length) parts.push('- 讨论过：' + questions.map((q, i) => `${i + 1}) ${q}`).join(' '));
      if (answers.length) parts.push('- 结论摘录：' + answers.map((a, i) => `${i + 1}) ${a}`).join(' '));
      this.setSummary(id, JSON.stringify({ at: Date.now(), text: parts.join('\n'), watermark: session.message_count }));
    } catch (err) {
      // 蓝方审查 FIX：降级留痕（与 search 同口径，编程错误不得完全静默）。
      console.warn('[summary] 摘要生成失败（降级为不注入）:', err instanceof Error ? err.message : String(err));
    }
  }

  /** 读摘要生成时的 message 水位；坏 JSON / 缺字段一律回落 0（下一次即触发重生成）。 */
  private summaryWatermark(summaryJson: string): number {
    try {
      const parsed = JSON.parse(summaryJson) as { watermark?: unknown };
      return typeof parsed.watermark === 'number' && Number.isFinite(parsed.watermark)
        ? parsed.watermark
        : 0;
    } catch {
      return 0;
    }
  }
}
