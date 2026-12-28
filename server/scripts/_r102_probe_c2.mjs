// 轮 102 · 事实取证：R101-C2 交叉热点（executor.service.ts 2→3）精确构成。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');

const report = JSON.parse(readFileSync(join(repo, 'docs', 'review', 'round102-gate-baseline.json'), 'utf8'));

const hot = report.findings.filter((f) => f.rule === 'X2L-cross-hotspot');
console.log('--- X2L-cross-hotspot findings (全仓) ---');
for (const h of hot) console.log(`  ${h.file}:${h.line} ${h.symbol}  ${h.evidence}`);

console.log('\n--- hotspots[] (top 20) ---');
for (const h of report.hotspots) {
  console.log(`  ${h.file}:${h.startLine} ${h.symbol} C=${h.cyclomatic} depth=${h.maxDepth} lines=${h.lineCount} A=[${h.aRules.join(',')}] B=[${h.bRules.join(',')}] score=${h.score}`);
}

console.log('\n--- 该文件上所有 finding ---');
for (const f of report.findings) {
  if (!f.file.includes('executor.service')) continue;
  console.log(`  ${f.severity} ${f.rule} L${f.line} ${f.symbol}  silenced=${f.silenced}`);
}
