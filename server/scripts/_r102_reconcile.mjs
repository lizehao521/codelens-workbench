// 轮 102 · 对账：tests/scripts 失败清单与既有红基线名单比对（只对本轮引入的红负责）。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');

const r = JSON.parse(readFileSync(join(repo, 'docs', 'review', 'round102-scripts-vitest.json'), 'utf8'));

const failed = [];
for (const tr of r.testResults) {
  const name = tr.name.replace(/\\/g, '/').split('/').pop();
  for (const a of tr.assertionResults) {
    if (a.status === 'failed') failed.push(`${name} > ${a.title}`);
  }
}

console.log(`总数 passed=${r.numPassedTests} failed=${r.numFailedTests} total=${r.numTotalTests}`);
console.log(`\n--- 失败清单（${failed.length}）---`);
for (const f of failed) console.log(`  ${f}`);

// 既有红基线名单（轮 101 记录）：version-ssot-check ×3 · playbook-injection ×1 ·
// check-defects ×2 · check-doc-figures ×1 · check-review-independence ×2
const baselineFiles = ['check-defects', 'check-doc-figures', 'check-review-independence'];
const newRed = failed.filter((f) => !baselineFiles.some((b) => f.startsWith(b)));
console.log(`\n--- 本轮引入红（不在基线名单）${newRed.length} 条 ---`);
for (const f of newRed) console.log(`  NEW: ${f}`);
