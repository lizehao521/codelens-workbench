/**
 * Session repository: CRUD, device tokens, recovery codes (hash-only, ADR-022).
 * 批次 2.6 从 services/memory/ 收口至 repositories/ 单一实现。
 */

import type { Db } from './db.js';
import { newUuid } from '../utils/hash.js';
import { searchSessions } from '../services/memory/session-search.js';
import {
  setRecoveryCode,
  consumeRecoveryCode,
  registerRecoveryFailure,
  rebindDevice,
  recoverCode,
} from '../services/memory/session-recovery.js';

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

  create(input: CreateSessionInput, id: string = newUuid()): SessionRow {
    const now = Date.now();
    const row: SessionRow = {
      id,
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

  /** 单条 INSERT：恢复码哈希直接按真实 session id 加盐写入，无占位哈希与第二次 UPDATE。 */
  createWithRecoveryCode(
    input: Omit<CreateSessionInput, 'recoveryCodeHash'>,
    hashForId: (id: string) => string,
  ): SessionRow {
    const id = newUuid();
    return this.create({ ...input, recoveryCodeHash: hashForId(id) }, id);
  }

  get(id: string): SessionRow | undefined {
    return this.db.get<SessionRow>('SELECT * FROM sessions WHERE id = ?', [id]);
  }

  /** Lists sessions by device token hash(es); null = 内部无过滤（RecoveryService.recover 全表扫描）。 */
  list(limit: number, offset: number, deviceTokenHash?: string | readonly string[] | null, project?: string | null): { items: SessionRow[]; total: number } {
    const conditions: string[] = [];
    const params: Array<string | number> = [];
    const hashes = Array.isArray(deviceTokenHash)
      ? deviceTokenHash
      : deviceTokenHash ? [deviceTokenHash] : null;
    if (hashes !== null) {
      if (hashes.length === 0) return { items: [], total: 0 };
      conditions.push(`device_token_hash IN (${hashes.map(() => '?').join(', ')})`);
      params.push(...hashes);
    }
    if (project) {
      conditions.push('project = ?');
      params.push(project);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const totalRow = this.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM sessions ${where}`, params);
    const items = this.db.all<SessionRow>(
      `SELECT * FROM sessions ${where} ORDER BY updated_at DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );
    return { items, total: totalRow?.n ?? 0 };
  }

  /** 多设备令牌单次查询（F-10）：空数组 fail-closed 空集，绝不退化成全表查询。 */
  listByDeviceTokenHashes(limit: number, offset: number, hashes: readonly string[], project?: string | null): { items: SessionRow[]; total: number } {
    return this.list(limit, offset, hashes, project);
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
    if (fields.title !== undefined) {
      sets.push('title = ?');
      params.push(fields.title.slice(0, 200));
    }
    if (fields.provider !== undefined) {
      sets.push('provider = ?');
      params.push(fields.provider);
    }
    if (fields.model !== undefined) {
      sets.push('model = ?');
      params.push(fields.model);
      sets.push('degraded = 0');
    }
    if (fields.thinkingLevel !== undefined) {
      if (fields.thinkingLevel < 0 || fields.thinkingLevel > 3) {
        throw new Error('thinkingLevel 必须在 0-3 之间');
      }
      sets.push('thinking_level = ?');
      params.push(fields.thinkingLevel);
    }
    if (fields.project !== undefined) {
      const p = fields.project.trim().slice(0, 64) || '默认';
      sets.push('project = ?');
      params.push(p);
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

  /** R33-C2：负增量（resume 回退回落）夹取到 0 —— 计数器不得为负。 */
  bumpCounters(id: string, messageCountDelta: number, tokensDelta: number): void {
    this.db.run(
      `UPDATE sessions
          SET message_count = MAX(0, message_count + ?), total_tokens = MAX(0, total_tokens + ?), updated_at = ?
        WHERE id = ?`,
      [messageCountDelta, tokensDelta, Date.now(), id],
    );
  }

  setDegraded(id: string, degraded: boolean): void {
    this.db.run('UPDATE sessions SET degraded = ?, updated_at = ? WHERE id = ?', [degraded ? 1 : 0, Date.now(), id]);
  }

  setSummary(id: string, summaryJson: string): void {
    this.db.run('UPDATE sessions SET summary = ?, updated_at = ? WHERE id = ?', [summaryJson, Date.now(), id]);
  }


  // ── recovery-code lifecycle (AC-05)：原语在 session-recovery.ts ─────────────

  setRecoveryCode(id: string, codeHash: string): void { setRecoveryCode(this.db, id, codeHash); }
  consumeRecoveryCode(id: string): boolean { return consumeRecoveryCode(this.db, id); }
  registerRecoveryFailure(id: string, lockedUntil: number | null): void { registerRecoveryFailure(this.db, id, lockedUntil); }
  rebindDevice(id: string, deviceTokenHash: string): void { rebindDevice(this.db, id, deviceTokenHash); }
  /** 原子消耗恢复码 + 重绑设备（同一事务；已消耗时返回 false 且不重绑）。 */
  recoverCode(id: string, deviceTokenHash: string): boolean { return recoverCode(this.db, id, deviceTokenHash); }

  // ── 片4 知识管理：跨会话检索 + 自动摘要 ────────────────────────────────────

  /**
   * 跨会话检索（设备作用域）：在本人会话的 summary 与 assistant/user 正文里做 LIKE 匹配。
   * 摘要命中优先于正文命中（知识沉淀的结论比流水账更值得召回）；同会话只取最佳片段。
   * 失败/空结果返回空数组，绝不抛错（检索是增强项，不是链路依赖）。
   */
  search(query: string, deviceTokenHash: string | readonly string[] | null, limit = 10): SearchHit[] {
    return searchSessions(this.db, query, deviceTokenHash, limit);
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
      return typeof parsed.watermark === 'number' && Number.isFinite(parsed.watermark) ? parsed.watermark : 0;
    } catch {
      return 0;
    }
  }
}
