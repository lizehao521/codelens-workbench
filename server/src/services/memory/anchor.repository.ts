/** Anchor repository: CRUD for context anchors (RAG retrieval enhancement). */

import type { Db } from '../../repositories/db.js';
import { newUuid } from '../../utils/hash.js';
import { escapeRegExp } from '../../utils/regex-safety.js';

/** LIKE 字面量转义：`%`、`_` 与 ESCAPE 字符 `\` 三字符按字面量匹配（ESCAPE '\'）。 */
export function escapeLike(input: string): string {
  return input.replace(/[%_\\]/g, (m) => '\\' + m);
}

/** 锚点来源枚举白名单（R15-C6 / P-13：控制器按它做 fail-closed 校验，不再裸强转）。 */
export const ANCHOR_SOURCE_TYPES = ['code', 'doc', 'explicit', 'tool_result'] as const;

export interface AnchorRow {
  id: string;
  session_id: string;
  source_type: (typeof ANCHOR_SOURCE_TYPES)[number];
  slug: string;
  title: string;
  content: string;
  file_path: string | null;
  line_start: number | null;
  line_end: number | null;
  metadata_json: string;
  created_at: number;
}

export interface InsertAnchorInput {
  sessionId: string;
  sourceType: AnchorRow['source_type'];
  slug: string;
  title: string;
  content: string;
  filePath?: string | null;
  lineStart?: number | null;
  lineEnd?: number | null;
  metadata?: Record<string, unknown>;
}

export interface AnchorSearchResult {
  anchor: AnchorRow;
  score: number;
  snippet: string;
}

export class AnchorRepository {
  constructor(private readonly db: Db) {}

  insert(input: InsertAnchorInput): AnchorRow {
    const now = Date.now();
    const row: AnchorRow = {
      id: newUuid(),
      session_id: input.sessionId,
      source_type: input.sourceType,
      slug: input.slug,
      title: input.title,
      content: input.content,
      file_path: input.filePath ?? null,
      line_start: input.lineStart ?? null,
      line_end: input.lineEnd ?? null,
      metadata_json: JSON.stringify(input.metadata ?? {}),
      created_at: now,
    };
    this.db.run(
      `INSERT INTO anchors
         (id, session_id, source_type, slug, title, content, file_path, line_start, line_end, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id, row.session_id, row.source_type, row.slug, row.title, row.content,
        row.file_path, row.line_start, row.line_end, row.metadata_json, row.created_at,
      ],
    );
    return row;
  }

  /**
   * Bulk insert anchors (for batch extraction from files).
   * Uses a transaction for performance.
   */
  insertMany(inputs: InsertAnchorInput[]): AnchorRow[] {
    if (inputs.length === 0) return [];
    return this.db.transaction(() => {
      const rows: AnchorRow[] = [];
      for (const input of inputs) {
        rows.push(this.insert(input));
      }
      return rows;
    });
  }

  get(id: string): AnchorRow | undefined {
    return this.db.get<AnchorRow>('SELECT * FROM anchors WHERE id = ?', [id]);
  }

  getBySlug(sessionId: string, slug: string): AnchorRow | undefined {
    return this.db.get<AnchorRow>(
      'SELECT * FROM anchors WHERE session_id = ? AND slug = ? ORDER BY created_at DESC LIMIT 1',
      [sessionId, slug],
    );
  }

  listBySession(sessionId: string, limit = 100, offset = 0): AnchorRow[] {
    return this.db.all<AnchorRow>(
      'SELECT * FROM anchors WHERE session_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?',
      [sessionId, limit, offset],
    );
  }

  listBySourceType(sessionId: string, sourceType: AnchorRow['source_type']): AnchorRow[] {
    return this.db.all<AnchorRow>(
      'SELECT * FROM anchors WHERE session_id = ? AND source_type = ? ORDER BY created_at DESC',
      [sessionId, sourceType],
    );
  }

  /**
   * Search anchors by query string (simple LIKE-based search for now).
   * Returns anchors with a relevance score and content snippet.
   */
  search(sessionId: string, query: string, limit = 20): AnchorSearchResult[] {
    const terms = query.trim().split(/\s+/).filter((t) => t.length > 0);
    if (terms.length === 0) return [];

    // Build a simple scoring query: count term occurrences in title + content.
    // R13-C4：term 是用户输入的字面量，先转义 LIKE 通配符（% / _ / \）再包 %。
    const likeClauses = terms.map(() => "(title LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\')").join(' OR ');
    const params: (string | number)[] = [];
    // SELECT clause params (2 per term) - must match SQL placeholder order
    for (const term of terms) {
      const likeTerm = `%${escapeLike(term)}%`;
      params.push(likeTerm, likeTerm);
    }
    // session_id for WHERE clause
    params.push(sessionId);
    // WHERE clause params (2 per term)
    for (const term of terms) {
      const likeTerm = `%${escapeLike(term)}%`;
      params.push(likeTerm, likeTerm);
    }
    // LIMIT
    params.push(limit);

    const rows = this.db.all<AnchorRow & { match_count: number }>(
      `SELECT *, (
         ${terms.map(() => "((title LIKE ? ESCAPE '\\') + (content LIKE ? ESCAPE '\\'))").join(' + ')}
       ) AS match_count
       FROM anchors
       WHERE session_id = ? AND (${likeClauses})
       ORDER BY match_count DESC, created_at DESC
       LIMIT ?`,
      params,
    );

    return rows.map((row) => ({
      anchor: row,
      score: row.match_count / (terms.length * 2), // normalize to 0-1
      snippet: this.makeSnippet(row.content, terms),
    }));
  }

  /**
   * Search anchors by slug prefix (for @anchor:slug references).
   */
  searchBySlugPrefix(sessionId: string, slugPrefix: string, limit = 10): AnchorRow[] {
    return this.db.all<AnchorRow>(
      "SELECT * FROM anchors WHERE session_id = ? AND slug LIKE ? ESCAPE '\\' ORDER BY created_at DESC LIMIT ?",
      [sessionId, `${escapeLike(slugPrefix)}%`, limit],
    );
  }

  deleteBySession(sessionId: string): number {
    return this.db.run('DELETE FROM anchors WHERE session_id = ?', [sessionId]).changes;
  }

  delete(id: string): boolean {
    return this.db.run('DELETE FROM anchors WHERE id = ?', [id]).changes === 1;
  }

  private makeSnippet(content: string, terms: string[]): string {
    const lowerContent = content.toLowerCase();
    let bestPos = -1;
    let bestScore = -1;

    // Find position with most term matches nearby
    for (let i = 0; i < lowerContent.length; i += 50) {
      const window = lowerContent.slice(i, i + 200);
      let score = 0;
      for (const term of terms) {
        const termLower = term.toLowerCase();
        const matches = (window.match(new RegExp(escapeRegExp(termLower), 'g')) ?? []).length;
        score += matches;
      }
      if (score > bestScore) {
        bestScore = score;
        bestPos = i;
      }
    }

    const start = Math.max(0, bestPos - 50);
    const end = Math.min(content.length, start + 300);
    let snippet = content.slice(start, end);
    if (start > 0) snippet = '...' + snippet;
    if (end < content.length) snippet = snippet + '...';
    return snippet;
  }
}