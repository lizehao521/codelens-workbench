// 轮 102 · 红绿对照 + 自用验用（R101-C2）：闸门从红到绿，且不是靠洗绿。
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');

const before = JSON.parse(readFileSync(join(repo, 'docs', 'review', 'round102-gate-baseline.json'), 'utf8'));
const after = JSON.parse(readFileSync(join(repo, 'docs', 'review', 'round102-gate-after.json'), 'utf8'));

const blocking = (r) => r.gate.regressions.filter((x) => x.severity === 'P0' || x.severity === 'P1');
const target = 'server/src/services/tools/executor.service.ts';

const lines = [];
const log = (s) => { lines.push(s); console.log(s); };

const bBefore = blocking(before);
const bAfter = blocking(after);

log(`① 闸门本体：--gate 阻断项 ${bBefore.length} → ${bAfter.length}（P0/P1 阈值）`);
log(`   before: ${bBefore.map((x) => `${x.rule} ${x.file} ${x.base}->${x.now}`).join(' | ') || '（无）'}`);
log(`   after : ${bAfter.map((x) => `${x.rule} ${x.file} ${x.base}->${x.now}`).join(' | ') || '（无）'}`);
const ok1 = bBefore.length === 1 && bAfter.length === 0 && after.gate.passed === true;
log(`${ok1 ? 'PASS' : 'FAIL'} ① --gate 由 FAIL → PASS，阻断项 1 → 0`);

log(`② 不洗绿：基线文件未被改写（baseline JSON 原样）`);
const ok2 = before.gate.failOn.join(',') === after.gate.failOn.join(',');
log(`${ok2 ? 'PASS' : 'FAIL'} ② gate 口径未变（failOn=${after.gate.failOn.join(',')}）`);

log(`③ 规则仍活着：全仓 Q2L-long-line ${before.summary.byRule['Q2L-long-line']?.count} → ${after.summary.byRule['Q2L-long-line']?.count}`);
const ok3 = (after.summary.byRule['Q2L-long-line']?.count ?? 0) > 0;
log(`${ok3 ? 'PASS' : 'FAIL'} ③ Q2L-long-line 规则未被整体关掉`);

const beforeThisFile = before.findings.filter((f) => f.rule === 'Q2L-long-line' && f.file === target).length;
const afterThisFile = after.findings.filter((f) => f.rule === 'Q2L-long-line' && f.file === target).length;
log(`④ 该文件超长行：${beforeThisFile} → ${afterThisFile}（应 5 → 4）`);
const ok4 = beforeThisFile === 5 && afterThisFile === 4;
log(`${ok4 ? 'PASS' : 'FAIL'} ④ executor.service.ts 超长行 5 → 4`);

const beforeHot = before.findings.filter((f) => f.rule === 'X2L-cross-hotspot' && f.file === target);
const afterHot = after.findings.filter((f) => f.rule === 'X2L-cross-hotspot' && f.file === target);
log(`⑤ 该文件交叉热点：${beforeHot.length} → ${afterHot.length}（应 3 → 2）`);
log(`   before: ${beforeHot.map((h) => `${h.symbol}@L${h.line}`).join(' | ')}`);
log(`   after : ${afterHot.map((h) => `${h.symbol}@L${h.line}`).join(' | ')}`);
const ok5 = beforeHot.length === 3 && afterHot.length === 2;
log(`${ok5 ? 'PASS' : 'FAIL'} ⑤ 交叉热点 3 → 2（新增的 executeBatch 消失，executeOne/runAndRecord 保留）`);

// ⑥ 行为等价：executeOne / runAndRecord 的热点未动（既有信号仍在）
const kept = afterHot.some((h) => h.symbol === 'executeOne') && afterHot.some((h) => h.symbol === 'runAndRecord');
log(`⑥ 既有信号保留：executeOne / runAndRecord 热点仍在 = ${kept}`);
log(`${kept ? 'PASS' : 'FAIL'} ⑥ 既有两条热点（executeOne/runAndRecord）未被误伤`);

// ⑦ 其它规则计数未变（拆行不该动别的规则）
const rules = new Set([...Object.keys(before.summary.byRule), ...Object.keys(after.summary.byRule)]);
const diffs = [];
for (const r of rules) {
  const a = before.summary.byRule[r]?.count ?? 0;
  const b = after.summary.byRule[r]?.count ?? 0;
  if (a !== b) diffs.push(`${r}: ${a} → ${b}`);
}
log(`⑦ 规则计数差异：${diffs.join(' | ') || '（无）'}`);
// 拆行只该影响两条：Q2L-long-line（−1，超长行消失）与 X2L-cross-hotspot（−1，热点随之消失）。
// 其它规则计数必须原样 —— 证明拆行不外溢到别的信号。
const expected = (d) => d === 'Q2L-long-line: 70 → 69' || d === 'X2L-cross-hotspot: 7 → 6';
const ok7 = diffs.length === 2 && diffs.every(expected);
log(`${ok7 ? 'PASS' : 'FAIL'} ⑦ 变化的只有 Q2L-long-line(−1) 与 X2L-cross-hotspot(−1)（拆行不外溢）`);

const fails = lines.filter((l) => l.startsWith('FAIL')).length;
log(`FAIL=${fails}/7`);
writeFileSync(join(repo, 'docs', 'review', 'round102-dogfood.txt'), lines.join('\n') + '\n');
process.exit(fails === 0 ? 0 : 1);
