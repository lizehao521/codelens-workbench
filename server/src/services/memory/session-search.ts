/**
 * 跨会话检索实现（session.repository.search 的 SQL 与去重逻辑外移）。
 *
 * 为什么独立：仓库文件受行数棘轮约束，检索 SQL/装配是最长且最不依赖类状态的
 * 一段；外移后 repository 只保留一行委托，检索口径仍可单点阅读与评审。
 *
 * 口径要点（沿用原实现，未改语义）：
 * - 转义 LIKE 通配符与 ESCAPE 字符本身（红蓝对抗 FIX：[%_\\] 三字符）；
 * - INSTR 用原始词定位片段、LIKE 用转义模式过滤，7 占位符对应 7 参数；
 * - 摘要命中优先于正文命中，同会话只取最佳片段；
 * - 失败/空结果返回空数组且留痕，绝不抛错（检索是增强项，非链路依赖）。
 */
import type { Db } from '../../repositories/db.js';
import type { SearchHit } from './session.repository.js';

export function searchSessions(
  db: Db,
  query: string,
  deviceTokenHash: string | null,
  limit: number,
): SearchHit[] {
  const q = query.trim();
  if (!q || !deviceTokenHash) return [];
  const like = `%${q.replace(/[%_\\]/g, (m) => '\\' + m)}%`;
  try {
    const rows = db.all<{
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
      [q, deviceTokenHash, like, q, deviceTokenHash, like, limit],
    );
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
