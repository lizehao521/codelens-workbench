/** Message repository: append-only log with segment structure (C-6). */

import type { Db } from '../../repositories/db.js';
import { newUuid } from '../../utils/hash.js';

export interface MessageRow {
  id: string;
  session_id: string;
  seq: number;
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  segments_json: string | null;
  reasoning_content: string | null;
  tool_calls_json: string | null;
  tool_call_id: string | null;
  finish_reason: string | null;
  usage_json: string | null;
  tokens: number;
  is_summary: number;
  created_at: number;
}

export interface InsertMessageInput {
  sessionId: string;
  role: MessageRow['role'];
  content: string;
  segmentsJson?: string | null;
  reasoningContent?: string | null;
  toolCallsJson?: string | null;
  toolCallId?: string | null;
  finishReason?: string | null;
  usageJson?: string | null;
  tokens?: number;
  isSummary?: boolean;
}

export class MessageRepository {
  constructor(private readonly db: Db) {}

  /**
   * Assigns the next in-session seq ATOMICALLY.
   *
   * 旧写法先 SELECT MAX(seq)+1 再 INSERT，两步之间无锁：多实例并发追加同一会话时
   * 会算出同一个 seq，靠 uq_messages_session_seq 唯一索引兜底抛 SQLITE_CONSTRAINT，
   * 结果是丢消息 / 500。改用与 policy.repository.ts:insertVersion 同款 CAS：
   * 只有「当前 MAX(seq)+1 仍等于本次预期」才落库；并发后写者 WHERE 不成立（0 行），
   * 重算预期再试，全程不抛约束异常。返回值契约（完整 MessageRow）不变。
   */
  insert(input: InsertMessageInput): MessageRow {
    const id = newUuid();
    const now = Date.now();
    for (;;) {
      const expected = this.db.get<{ next: number }>(
        'SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM messages WHERE session_id = ?',
        [input.sessionId],
      )?.next ?? 1;
      const row = this.db.get<MessageRow>(
        `INSERT INTO messages
           (id, session_id, seq, role, content, segments_json, reasoning_content,
            tool_calls_json, tool_call_id, finish_reason, usage_json, tokens, is_summary, created_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
         WHERE (SELECT COALESCE(MAX(seq), 0) + 1 FROM messages WHERE session_id = ?) = ?
         RETURNING *`,
        [
          id, input.sessionId, expected,
          input.role, input.content,
          input.segmentsJson ?? null,
          input.reasoningContent ?? null,
          input.toolCallsJson ?? null,
          input.toolCallId ?? null,
          input.finishReason ?? null,
          input.usageJson ?? null,
          input.tokens ?? 0,
          input.isSummary ? 1 : 0,
          now,
          input.sessionId, expected,
        ],
      );
      if (row) return row;
      // CAS miss：上一刻的预期已被并发写入推翻，带着新的 MAX 重算再试。
    }
  }

  /**
   * Inserts a row at an explicit seq, shifting every later row up by one.
   *
   * ContextManager needs this: a compaction anchor belongs at the head/tail
   * boundary it summarises, NOT at the end of the log. Appending it (what plain
   * `insert` does) makes it the newest row, so `lastAnchorIndex` resolves the
   * live region to everything AFTER the anchor — which is empty on the next
   * turn — and the L3 tail that AC-09 promises to keep is silently dropped
   * from every subsequent view. Shifting rows keeps history order truthful:
   * everything before the anchor is covered by the summary, everything after
   * it is still live.
   */
  insertAt(input: InsertMessageInput, seq: number): MessageRow {
    // TOCTOU：later 必须在写锁内读。旧写法在 db.transaction() 外先查 later，
    // 并发写入可在「查」与「开事务」之间插行，导致 seq 移位遗漏或撞唯一索引。
    // db.transaction() 是 deferred BEGIN（锁到首次写入才拿），挡不住这个窗口，
    // 所以这里直接 BEGIN IMMEDIATE——读 later 之前先拿写锁，窗口彻底关闭。
    try {
      this.db.raw.exec('BEGIN IMMEDIATE');
    } catch {
      // 已在外层事务中（无法嵌套 BEGIN）：退回 db.transaction() 的 SAVEPOINT 路径。
      // 外层若已写过数据就持有写锁，同样没有 TOCTOU 窗口；保持对既有调用兼容。
      return this.db.transaction(() => this.shiftAndInsert(input, seq));
    }
    try {
      const row = this.shiftAndInsert(input, seq);
      this.db.raw.exec('COMMIT');
      return row;
    } catch (err) {
      this.db.raw.exec('ROLLBACK');
      throw err;
    }
  }

  /** insertAt 的事务体：读 later + 逐行下移 + 在空出的 seq 上插入。 */
  private shiftAndInsert(input: InsertMessageInput, seq: number): MessageRow {
    const later = this.db.all<{ id: string; seq: number }>(
      'SELECT id, seq FROM messages WHERE session_id = ? AND seq >= ? ORDER BY seq DESC',
      [input.sessionId, seq],
    );
    // Descending: the largest row moves into an empty slot first, so each
    // write frees the slot the next write targets (uq_messages_session_seq).
    for (const row of later) {
      this.db.run('UPDATE messages SET seq = ? WHERE id = ?', [row.seq + 1, row.id]);
    }
    return this.insertWithSeq(input, seq);
  }

  private insertWithSeq(input: InsertMessageInput, seq: number): MessageRow {
    const now = Date.now();
    const row: MessageRow = {
      id: newUuid(),
      session_id: input.sessionId,
      seq,
      role: input.role,
      content: input.content,
      segments_json: input.segmentsJson ?? null,
      reasoning_content: input.reasoningContent ?? null,
      tool_calls_json: input.toolCallsJson ?? null,
      tool_call_id: input.toolCallId ?? null,
      finish_reason: input.finishReason ?? null,
      usage_json: input.usageJson ?? null,
      tokens: input.tokens ?? 0,
      is_summary: input.isSummary ? 1 : 0,
      created_at: now,
    };
    this.db.run(
      `INSERT INTO messages
         (id, session_id, seq, role, content, segments_json, reasoning_content,
          tool_calls_json, tool_call_id, finish_reason, usage_json, tokens, is_summary, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id, row.session_id, row.seq, row.role, row.content, row.segments_json,
        row.reasoning_content, row.tool_calls_json, row.tool_call_id, row.finish_reason,
        row.usage_json, row.tokens, row.is_summary, row.created_at,
      ],
    );
    return row;
  }

  listBySession(sessionId: string): MessageRow[] {
    return this.db.all<MessageRow>(
      'SELECT * FROM messages WHERE session_id = ? ORDER BY seq ASC',
      [sessionId],
    );
  }

  get(id: string): MessageRow | undefined {
    return this.db.get<MessageRow>('SELECT * FROM messages WHERE id = ?', [id]);
  }

  /** Finalizes an assistant message once the turn ends (segments, usage, finish reason). */
  finalize(
    id: string,
    fields: {
      content?: string;
      segmentsJson?: string | null;
      reasoningContent?: string | null;
      finishReason?: string | null;
      usageJson?: string | null;
      tokens?: number;
    },
  ): void {
    const sets: string[] = [];
    const params: Array<string | number | null> = [];
    if (fields.content !== undefined) { sets.push('content = ?'); params.push(fields.content); }
    if (fields.segmentsJson !== undefined) { sets.push('segments_json = ?'); params.push(fields.segmentsJson); }
    if (fields.reasoningContent !== undefined) { sets.push('reasoning_content = ?'); params.push(fields.reasoningContent); }
    if (fields.finishReason !== undefined) { sets.push('finish_reason = ?'); params.push(fields.finishReason); }
    if (fields.usageJson !== undefined) { sets.push('usage_json = ?'); params.push(fields.usageJson); }
    if (fields.tokens !== undefined) { sets.push('tokens = ?'); params.push(fields.tokens); }
    if (sets.length === 0) return;
    params.push(id);
    this.db.run(`UPDATE messages SET ${sets.join(', ')} WHERE id = ?`, params);
  }

  countBySession(sessionId: string): number {
    return this.db.get<{ n: number }>(
      'SELECT COUNT(*) AS n FROM messages WHERE session_id = ?', [sessionId],
    )?.n ?? 0;
  }

  /**
   * Rewinds the message log for AC-10 resume. Messages are append-only for audit,
   * but a resume re-runs history with different context — the stale tail is
   * replaced by fresh rows, and the superseded tool_calls are kept as `skipped`.
   *
   * R33-C2：返回 `{ removed, tokens }`（被删行数 + 被删行 token 合计）——调用方据此
   * 同款回落 `sessions.message_count` / `total_tokens`（此前只回条数，计数器只增不减）。
   */
  deleteAfter(sessionId: string, messageId: string | null): { removed: number; tokens: number } {
    const none = { removed: 0, tokens: 0 };
    if (!messageId) return none;
    const rows = this.listBySession(sessionId);
    const index = rows.findIndex((row) => row.id === messageId);
    if (index < 0) return none;
    const stale = rows.slice(index + 1);
    if (stale.length === 0) return none;
    this.db.transaction(() => {
      for (const row of stale) {
        this.db.run('DELETE FROM messages WHERE id = ?', [row.id]);
      }
    });
    const tokens = stale.reduce((n, row) => n + (Number.isFinite(row.tokens) ? row.tokens : 0), 0);
    return { removed: stale.length, tokens };
  }

  deleteById(messageId: string): boolean {
    return this.db.run('DELETE FROM messages WHERE id = ?', [messageId]).changes === 1;
  }

  /**
   * AUDIT-028 对账：按 messages.usage_json 聚合精确 prompt/completion 用量
   * （区别于 sessions.total_tokens 的 estimateTextTokens 估值）。损坏 JSON 按 0 计。
   * R46-C2：数值口径 = **有限非负**（`-5` / `1e999`→Infinity 这类合法 JSON 里的非法数值
   * 同样按 0 计）—— 否则 usage 端点会吐出负 token 账 / 合计 Infinity（序列化后成 null）。
   */
  usageBySession(sessionId: string): {
    promptTokens: number;
    completionTokens: number;
    byMessage: Array<{
      id: string;
      seq: number;
      role: MessageRow['role'];
      promptTokens: number;
      completionTokens: number;
    }>;
  } {
    const rows = this.listBySession(sessionId);
    let promptTokens = 0;
    let completionTokens = 0;
    const byMessage: Array<{
      id: string;
      seq: number;
      role: MessageRow['role'];
      promptTokens: number;
      completionTokens: number;
    }> = [];
    const finiteNonNeg = (v: unknown): number =>
      typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0;
    for (const row of rows) {
      let prompt = 0;
      let completion = 0;
      if (row.usage_json) {
        try {
          const parsed = JSON.parse(row.usage_json) as { promptTokens?: unknown; completionTokens?: unknown };
          prompt = finiteNonNeg(parsed.promptTokens);
          completion = finiteNonNeg(parsed.completionTokens);
        } catch {
          // 损坏的 usage_json 按 0 计
        }
      }
      promptTokens += prompt;
      completionTokens += completion;
      byMessage.push({ id: row.id, seq: row.seq, role: row.role, promptTokens: prompt, completionTokens: completion });
    }
    return { promptTokens, completionTokens, byMessage };
  }
}
