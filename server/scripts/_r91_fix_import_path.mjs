/**
 * R91-C1 修正 —— helper 的 import 路径修正：
 *   tests/*.test.ts        → './fixtures/mark-finished-camel-snake.js'
 *   tests/self-upgrade/*   → '../fixtures/mark-finished-camel-snake.js'
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve('tests');
const FILES = [
  'accounting-integrity.test.ts',
  'approval-dedup.test.ts',
  'executor-scope-marker.test.ts',
  'executor.service.test.ts',
  'mcp-first-use-approval.test.ts',
  'output-governance.test.ts',
  'review-facts-projection.test.ts',
  'self-upgrade/file-batch-atomicity.test.ts',
  'self-upgrade/fs-read-observation.test.ts',
  'sys-exec.test.ts',
  'tool-timeout-closure.test.ts',
  'tool-timeout-followup.test.ts',
];

const report = [];
for (const rel of FILES) {
  const file = path.join(ROOT, rel);
  const before = readFileSync(file, 'utf8');
  const correct = rel.startsWith('self-upgrade/') ? '../fixtures/mark-finished-camel-snake.js' : './fixtures/mark-finished-camel-snake.js';
  const after = before.replace(/'\.\.?\/\.\.\/fixtures\/mark-finished-camel-snake\.js'/, `'${correct}'`)
    .replace(/'\.\.\/fixtures\/mark-finished-camel-snake\.js'/, (m) => (correct === m.slice(1, -1) ? m : `'${correct}'`));
  if (after !== before) {
    writeFileSync(file, after, 'utf8');
    report.push({ file: rel, action: `-> ${correct}` });
  } else {
    report.push({ file: rel, action: 'unchanged' });
  }
}
for (const r of report) console.log(`${r.action.padEnd(40)} ${r.file}`);
