/**
 * 评审合并层（judge）—— 轮 53 · R53-C1。
 *
 * 对标差距（Qodo judge agent「合并 findings / 去重 / 滤低置信 → 单条评审意见」）：
 * 双向审查的两个方向按**规则**各自产出 findings —— 同一位置（file:line）常被多条
 * 规则同时命中（如 `X2L-cross-hotspot` + `Q2L-long-function` + `Q2L-high-cyclomatic`），
 * 报告里是 N 条复读条目；人工清单要自己去对行号才发现「其实是同一个函数」。
 *
 * 本模块只做一件事：按 (file, line) 把 findings 聚成**簇**（cluster），每簇给出
 * `{ file, line, severity, rules[], count, symbols[], direction }`：
 *   - `severity` = 簇内最高严重级（P0 < P1 < P2 < P3）；
 *   - `rules` = 去重后的规则 id（保持出现顺序）；
 *   - `count` = 该位置命中的 finding 条数（= 未合并前的复读条数）。
 *
 * 为什么**不改 gate 口径**：`--gate` 是「与 baseline 按 rule+file 比较」的阻断闸，
 * 合并簇是**展示/归类**层（同一批 findings 的另一种读法）。若拿簇去比基线，会把
 * 「同一规则同文件多行」折叠成 1 簇 → 与历史基线不可比（等于放宽闸门）。故 gate
 * 仍走原 findings 计数，簇只进 report.summary / report.clusters / md 段。
 *
 * 为什么不做「滤低置信」：本引擎的规则是确定性 AST 判定，没有置信度参数；CodeLens
 * 的「低置信」对应物已在别处 —— 严重级分层（P3/P2 默认不随 `--fail-on P0,P1` 阻断）。
 * 再叠一层「猜置信度」只会变成没有口径的静默丢弃（丢 findings = 静默洗绿）。
 */

const SEV_RANK = { P0: 0, P1: 1, P2: 2, P3: 3 };

/** 把 findings 按 (file, line) 聚簇；返回簇（按严重级 → 条数 → 文件行号排序）与统计。 */
export function mergeFindings(findings) {
  const list = Array.isArray(findings) ? findings : [];
  const map = new Map();
  for (const f of list) {
    if (!f || typeof f !== 'object') continue;
    const key = `${f.file}:${f.line}`;
    let c = map.get(key);
    if (!c) {
      c = {
        file: f.file,
        line: f.line,
        severity: f.severity,
        rules: [],
        count: 0,
        symbols: [],
        direction: f.direction,
      };
      map.set(key, c);
    }
    c.count += 1;
    if (!c.rules.includes(f.rule)) c.rules.push(f.rule);
    if (f.symbol && !c.symbols.includes(f.symbol)) c.symbols.push(f.symbol);
    if ((SEV_RANK[f.severity] ?? 9) < (SEV_RANK[c.severity] ?? 9)) c.severity = f.severity;
  }
  const clusters = [...map.values()].sort(
    (a, b) =>
      (SEV_RANK[a.severity] ?? 9) - (SEV_RANK[b.severity] ?? 9) ||
      b.count - a.count ||
      a.file.localeCompare(b.file) ||
      a.line - b.line,
  );
  const multi = clusters.filter((c) => c.count > 1).length;
  return {
    clusters,
    stats: {
      findings: list.length,
      clusters: clusters.length,
      /** 被合并掉的复读条数（findings − clusters）。 */
      merged: list.length - clusters.length,
      /** 同行多规则（count > 1）的簇数。 */
      multi,
    },
  };
}
