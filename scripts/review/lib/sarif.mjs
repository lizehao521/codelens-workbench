/**
 * sarif.mjs — cross-review 报告 → SARIF 2.1.0 输出（从 cross-review.mjs 拆出）。
 *
 * 职责单一：只做报告格式转换（report → SARIF），不参与扫描 / 门禁判定。
 * 行数棘轮（R9-RA-C8）：cross-review.mjs 超 562 豁免线，把无状态转换层拆到本模块，
 * 主文件保留扫描 + 交叉 + 门禁口径；阈值/规则语义仍在引擎，不改任何判定。
 */

/** P0/P1 → error，P2 → warning，其余 → note（SARIF level 映射）。 */
function sevToLevel(s) {
  return s === 'P0' || s === 'P1' ? 'error' : s === 'P2' ? 'warning' : 'note';
}

/** cross-review report → SARIF 2.1.0 JSON（纯函数）。 */
export function toSarif(report) {
  const ruleMap = new Map();
  for (const [id, v] of Object.entries(report.summary.byRule)) {
    ruleMap.set(id, {
      id,
      name: id,
      shortDescription: { text: v.title || id },
      defaultConfiguration: { level: sevToLevel(v.severity) },
      properties: { severity: v.severity, direction: v.direction },
    });
  }
  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'codelens-cross-review',
            informationUri: 'https://github.com/lizehao521/codelens-workbench',
            version: '1.0.0',
            rules: [...ruleMap.values()],
          },
        },
        results: report.findings.map((f) => ({
          ruleId: f.rule,
          level: sevToLevel(f.severity),
          message: { text: `[${f.severity}] ${f.title}｜${f.why}｜建议: ${f.suggestion}｜证据: ${f.evidence}` },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: f.file, uriBaseId: '%SRCROOT%' },
                region: { startLine: f.line, startColumn: f.column || 1 },
              },
            },
          ],
          properties: { severity: f.severity, direction: f.direction, symbol: f.symbol },
        })),
      },
    ],
  };
}