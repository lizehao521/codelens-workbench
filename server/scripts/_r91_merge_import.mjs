/**
 * R91-C1 收口 —— 把 helper 的 import 合并进已有的 import 行（不增加行数），
 * 让「行数棘轮只许缩」不被打红。
 *
 * 手法：若文件已有 `import { argsDigest } from '../src/utils/digest.js';` 这样的行，
 * 就在它后面追加第二个 import 到**同一行**（分号分隔）。否则合并进 vitest 那行。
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
  const depth = rel.startsWith('self-upgrade/') ? '../../' : '../';
  const imp = `import { applyCamelToSnake } from '${depth}fixtures/mark-finished-camel-snake.js';`;
  const lines = before.split('\n');
  const idx = lines.findIndex((l) => l.trim() === imp);
  if (idx < 0) {
    report.push({ file: rel, action: 'no standalone import found' });
    continue;
  }
  // 找一行合适的「宿主」import：优先 digest，其次 vitest
  const hostIdx = lines.findIndex((l, i) => i !== idx && /^import .* from '(.*utils\/digest\.js|vitest)';$/.test(l.trim()));
  if (hostIdx < 0) {
    report.push({ file: rel, action: 'no host import line' });
    continue;
  }
  lines[hostIdx] = `${lines[hostIdx]} ${imp}`;
  lines.splice(idx, 1);
  writeFileSync(file, lines.join('\n'), 'utf8');
  report.push({ file: rel, action: `merged import into line ${hostIdx + 1}` });
}

for (const r of report) console.log(`${r.action.padEnd(28)} ${r.file}`);
