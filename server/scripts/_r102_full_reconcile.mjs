// 轮 102 · 全量回归对账：区分「本轮引入红」与「既有红基线名单」。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');

const r = JSON.parse(readFileSync(join(repo, 'docs', 'review', 'round102-full-vitest.json'), 'utf8'));

const failed = [];
for (const tr of r.testResults) {
  const name = tr.name.replace(/\\/g, '/').split('/').pop();
  for (const a of tr.assertionResults) {
    if (a.status === 'failed') failed.push({ file: name, title: a.title });
  }
}

console.log(`总数 passed=${r.numPassedTests} failed=${r.numFailedTests} total=${r.numTotalTests} files=${r.testResults.length}`);

// 既有红基线名单（轮 101 记录 · 9 条）
const baselineFiles = [
  'check-defects', 'check-doc-figures', 'check-review-independence',
  'version-ssot-check', 'playbook-injection',
];
const newRed = failed.filter((f) => !baselineFiles.some((b) => f.file.startsWith(b)));

console.log(`\n--- 失败清单（${failed.length}）---`);
for (const f of failed) console.log(`  ${f.file} > ${f.title}`);

console.log(`\n--- 本轮引入红（不在基线名单）${newRed.length} 条 ---`);
for (const f of newRed) console.log(`  NEW: ${f.file} > ${f.title}`);
