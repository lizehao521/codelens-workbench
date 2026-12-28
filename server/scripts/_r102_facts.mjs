// 轮 102 · 事实取证：闸门回归项按严重级/规则/文件分类，判断哪些是本轮引入。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');

const report = JSON.parse(readFileSync(join(repo, 'docs', 'review', 'round102-gate-baseline.json'), 'utf8'));
const g = report.gate;
const bySev = { P0: 0, P1: 0, P2: 0, P3: 0 };
for (const r of g.regressions) bySev[r.severity] = (bySev[r.severity] || 0) + 1;

const facts = {
  filesScanned: report.filesScanned,
  summary: report.summary,
  gate: { passed: g.passed, regressions: g.regressions.length, blockingCount: g.blockingCount, failOn: g.failOn, bySeverity: bySev },
  blocking: g.regressions.filter((x) => x.severity === 'P0' || x.severity === 'P1'),
  p2Top: g.regressions.filter((x) => x.severity === 'P2').slice(0, 10),
  p2ByRule: {},
};
for (const r of g.regressions) {
  if (r.severity !== 'P2') continue;
  facts.p2ByRule[r.rule] = (facts.p2ByRule[r.rule] || 0) + 1;
}
facts.silenced = report.summary.silenced;
facts.silencedByRule = {};
for (const f of report.silencedFindings) {
  facts.silencedByRule[f.rule] = (facts.silencedByRule[f.rule] || 0) + 1;
}

console.log(JSON.stringify(facts, null, 2));
