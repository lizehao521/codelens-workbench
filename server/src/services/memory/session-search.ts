/**
 * 跨会话检索实现（session.repository.search 的 SQL 与去重逻辑外移）。
 *
 * 为什么独立：仓库文件受行数棘轮约束，检索 SQL/装配是最长且最不依赖类状态
 * 的一段；外移后 repository 只保留一行委托，检索口径仍可单点阅读与评审。
 *
 * 口径要点（沿用原实现，未改语义）：
 * - 转义 LIKE 通配符与 ESCAPE 字符本身（红蓝对抗 FIX：[%_\\] 三字符）；
 * - INSTR 用原始词定位片段、LIKE 用转义模式过滤，n 个设备令牌哈希时为
 *   `5 + 2n` 个占位符对应 `5 + 2n` 个参数（单令牌时 7）；
 * - 摘要命中优先于正文命中，同会话只取最佳片段；
 * - 失败/空结果返回空数组且留痕，绝不抛错（检索是增强项，非链路依赖）。
 *
 * 轮 13 修复（R13-C1 / R13-C2）：
 * - LIMIT 不再作用于去重前的原始行：先按会话取最佳一条（ROW_NUMBER 窗口），
 *   再按 rank / updated_at 排序截断——一条会话的多条命中不再挤占其它会话；
 *   同会话多条正文命中时取最新一条（hit_at DESC），摘要命中恒优先（rank 0）。
 * - snippet 的 INSTR 两侧 LOWER() 折叠，与 LIKE 的 ASCII 大小写不敏感同口径，
 *   命中词不再因大小写差异被从正文开头开窗。
 */
import type { Db } from '../../repositories/db.js';
import type { SearchHit } from './session.repository.js';

export function searchSessions(
  db: Db,
  query: string,
  deviceTokenHash: string | readonly string[] | null,
  limit: number,
): SearchHit[] {
  const q = query.trim();
  const hashes = Array.isArray(deviceTokenHash)
    ? deviceTokenHash
    : deviceTokenHash ? [deviceTokenHash] : [];
  if (!q || hashes.length === 0) return [];
  const inClause = `s.device_token_hash IN (${hashes.map(() => '?').join(', ')})`;
  const like = `%${q.replace(/[%_\\]/g, (m) => '\\' + m)}%`;
  try {
    const rows = db.all<{
      session_id: string; title: string; project: string; updated_at: number;
      source: 'summary' | 'message'; snippet: string;
    }>(`
        WITH hits AS (
          SELECT s.id AS session_id, s.title, s.project, s.updated_at,
                 'summary' AS source,
                 SUBSTR(s.summary, MAX(1, INSTR(LOWER(s.summary), LOWER(?)) - 40), 160) AS snippet,
                 0 AS rank, 0 AS hit_at
            FROM sessions s
           WHERE ${inClause} AND s.summary IS NOT NULL AND s.summary LIKE ? ESCAPE '\\'
          UNION ALL
          SELECT s.id AS session_id, s.title, s.project, s.updated_at,
                 'message' AS source,
                 SUBSTR(m.content, MAX(1, INSTR(LOWER(m.content), LOWER(?)) - 40), 160) AS snippet,
                 1 AS rank, m.created_at AS hit_at
            FROM messages m JOIN sessions s ON s.id = m.session_id
           WHERE ${inClause} AND m.role IN ('user', 'assistant') AND m.content LIKE ? ESCAPE '\\'
        ),
        best AS (
          SELECT hits.*,
                 ROW_NUMBER() OVER (PARTITION BY session_id ORDER BY rank ASC, hit_at DESC, updated_at DESC) AS rn
            FROM hits
        )
        SELECT session_id, title, project, updated_at, source, snippet
          FROM best
         WHERE rn = 1
         ORDER BY rank ASC, updated_at DESC
         LIMIT ?`,
      [q, ...hashes, like, q, ...hashes, like, limit],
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
