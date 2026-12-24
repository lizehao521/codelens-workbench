/**
 * Anchor extraction, storage, and retrieval service.
 * Strengthens Memory dimension: persists contextual anchors for session continuity.
 */

import type { Db } from '../../repositories/db.js';
import { escapeLike, type InsertAnchorInput, type AnchorRow } from './anchor.repository.js';

let _db: Db;

export function setDb(database: Db) {
  _db = database;
}

export interface SearchAnchorsOptions {
  sessionId: string;
  query?: string;
  slugPrefix?: string;
  sourceType?: AnchorRow['source_type'];
  limit?: number;
}

export class AnchorService {
  private readonly db: Db;

  constructor(db?: Db) {
    this.db = db ?? _db;
  }

  async storeAnchors(anchors: InsertAnchorInput[]): Promise<number> {
    if (anchors.length === 0) return 0;
    const stmt = this.db.raw.prepare(`
      INSERT INTO anchors (session_id, source_type, slug, title, content, file_path, line_start, line_end, metadata_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    this.db.transaction(() => {
      const now = Date.now();
      for (const a of anchors) {
        stmt.run(
          a.sessionId,
          a.sourceType,
          a.slug,
          a.title,
          a.content,
          a.filePath ?? null,
          a.lineStart ?? null,
          a.lineEnd ?? null,
          a.metadata ? JSON.stringify(a.metadata) : '{}',
          now,
        );
      }
    });
    return anchors.length;
  }

  async storeAnchor(anchor: InsertAnchorInput): Promise<number> {
    return this.storeAnchors([anchor]);
  }

  searchAnchors(options: SearchAnchorsOptions): AnchorRow[] {
    const { sessionId, query, slugPrefix, sourceType, limit = 50 } = options;
    // limit 来自调用方/环境，NaN/负数/超大值都不能进 SQL
    const safeLimit = Number.isFinite(limit) ? Math.min(Math.max(Math.trunc(limit), 1), 500) : 50;
    let sql = 'SELECT * FROM anchors WHERE session_id = ?';
    const params: (string | number)[] = [sessionId];

    if (slugPrefix) {
      sql += ' AND slug LIKE ?';
      params.push(`${slugPrefix}%`);
    }
    if (sourceType) {
      sql += ' AND source_type = ?';
      params.push(sourceType);
    }
    if (query) {
      // R13-C4：query 是字面量关键词，先转义 LIKE 通配符（% / _ / \）。
      sql += " AND (title LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\')";
      const q = `%${escapeLike(query)}%`;
      params.push(q, q);
    }
    sql += ' ORDER BY created_at DESC LIMIT ?';
    params.push(safeLimit);

    return this.db.raw.prepare(sql).all(...params) as unknown as AnchorRow[];
  }

  getBySlug(sessionId: string, slug: string): AnchorRow | undefined {
    return this.db.raw.prepare('SELECT * FROM anchors WHERE session_id = ? AND slug = ?').get(sessionId, slug as string) as AnchorRow | undefined;
  }

  /** R13-C5：纯同步 DB 删除——此前 async 让 controller 把 Promise 塞进 res.json（deleted:{}）。 */
  deleteBySession(sessionId: string): number {
    const result = this.db.raw.prepare('DELETE FROM anchors WHERE session_id = ?').run(sessionId);
    return Number(result.changes);
  }

  extractFromMessage(messageId: string, content: string, sessionId: string): InsertAnchorInput[] {
    const anchors: InsertAnchorInput[] = [];

    anchors.push(...this.extractExplicitReferences(content, sessionId));

    const codeBlockRegex = /```(\w+)?\n([\s\S]*?)```/g;
    let match: RegExpExecArray | null;
    while ((match = codeBlockRegex.exec(content)) !== null) {
      const code = match[2] as string;
      const lang = match[1];
      const language = (lang ?? 'unknown') as string;
      anchors.push(...DefaultAnchorExtractor.extractFromCode(code, sessionId, language));
    }

    return anchors;
  }

  extractFromFile(filePath: string, content: string, sessionId: string): InsertAnchorInput[] {
    const ext = (filePath.split('.').pop()?.toLowerCase() ?? '') as string;
    const isCode = ['ts', 'tsx', 'js', 'jsx', 'py', 'rs', 'go', 'java', 'cpp', 'c', 'h', 'cs', 'rb', 'php', 'swift', 'kt'].includes(ext);
    const isDoc = ['md', 'mdx', 'rst', 'txt', 'adoc'].includes(ext);

    const anchors: InsertAnchorInput[] = [];

    if (isCode) {
      anchors.push(...DefaultAnchorExtractor.extractFromCode(content, sessionId, ext, filePath));
    }
    // if (isDoc) {
    //   anchors.push(...this.extractFromDocument(content, sessionId, filePath as string | null));
    // }

    return anchors;
  }

  extractExplicitReferences(text: string, sessionId: string): InsertAnchorInput[] {
    const anchors: InsertAnchorInput[] = [];
    const regex = /@anchor:([a-zA-Z0-9_-]+)(?:\s+"([^"]+)")?/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const [, slug, title] = match;
      const anchorSlug = slug as string;
      const anchorTitle = title ?? anchorSlug;
      anchors.push({
        sessionId,
        sourceType: 'explicit',
        slug: `anchor:${anchorSlug}`,
        title: anchorTitle,
        content: `Explicit anchor reference: @anchor:${anchorSlug}`,
        metadata: { originalSlug: anchorSlug, referencedAt: Date.now() },
      });
    }
    return anchors;
  }
}

interface CodePattern {
  readonly pattern: RegExp;
  readonly type: 'function' | 'class' | 'interface' | 'type' | 'const' | 'let' | 'var' | 'export' | 'import';
  readonly prefix: string;
  readonly multiline?: boolean;
}

class DefaultAnchorExtractor {
  static readonly CODE_PATTERNS: readonly CodePattern[] = [
    { pattern: /^function\s+(\w+)\s*\(/, type: 'function', prefix: 'fn' },
    { pattern: /^const\s+(\w+)\s*=\s*(?:async\s+)?\(/, type: 'function', prefix: 'fn' },
    { pattern: /^class\s+(\w+)/, type: 'class', prefix: 'class' },
    { pattern: /^interface\s+(\w+)/, type: 'interface', prefix: 'interface' },
    { pattern: /^type\s+(\w+)\s*=/, type: 'type', prefix: 'type' },
    { pattern: /^const\s+(\w+)\s*=/, type: 'const', prefix: 'const' },
    { pattern: /^let\s+(\w+)\s*=/, type: 'let', prefix: 'let' },
    { pattern: /^var\s+(\w+)\s*=/, type: 'var', prefix: 'var' },
    { pattern: /^export\s+(?:const|let|var|function|class|interface|type)\s+(\w+)/, type: 'export', prefix: 'export', multiline: true },
    { pattern: /^import\s+(?:\{\s*([^}]+?)\s*\}|(\w+))\s+from\s+['"][^'"]+['"]/, type: 'import', prefix: 'import', multiline: true },
  ] as const;

  static readonly DOC_PATTERNS = [
    { pattern: /^(#{1,6})\s+(.+)$/, type: 'doc' as const, prefix: 'heading', multiline: false },
    { pattern: /^(.+)\n[=-]{3,}$/, type: 'doc' as const, prefix: 'heading', multiline: true },
  ] as const;

  static extractFromCode(
    content: string,
    sessionId: string,
    lang: string | undefined,
    filePath?: string | null,
  ): InsertAnchorInput[] {
    const anchors: InsertAnchorInput[] = [];
    const lines = content.split('\n');
    const langValue = lang ?? 'unknown';

    for (const { pattern, type, prefix, multiline } of DefaultAnchorExtractor.CODE_PATTERNS) {
      const flags = multiline ? 'gm' : 'g';
      const regex = new RegExp(pattern.source, flags);
      let match: RegExpExecArray | null;
      while ((match = regex.exec(content)) !== null) {
        // For import pattern, name can be in match[1] (named import) or match[2] (default import)
        const name = type === 'import' ? (match[1] || match[2]) : match[1];
        if (!name) continue;

        const lineStart = content.slice(0, match.index).split('\n').length;
        const lineEnd = lineStart + (match[0].split('\n').length || 1);

        const contextStart = Math.max(0, lineStart - 6);
        const contextEnd = Math.min(lines.length, lineEnd + 5);
        const contextLines = lines.slice(contextStart, contextEnd);
        const contextBefore = contextLines.slice(0, lineStart - contextStart).join('\n');
        const contextAfter = contextLines.slice(lineStart - contextStart + 1).join('\n');

        anchors.push({
          sessionId,
          sourceType: 'code',
          slug: `${prefix}:${name}`,
          title: name,
          content: contextLines.join('\n'),
          filePath: (filePath ?? null) as string | null,
          lineStart,
          lineEnd,
          metadata: { language: langValue, contextBefore, contextAfter },
        } satisfies InsertAnchorInput);
      }
    }

    return anchors;
  }
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export { DefaultAnchorExtractor, slugify };