/**
 * 轮 115 · 汇总 vitest JSON 读数（总数 / 通过 / 失败 / pending / 失败名单）。
 * 用法：node scripts/_r115_vsum.mjs <json路径> [<json路径2> ...]
 *   → 打印 JSON 摘要，并把摘要写到同目录的 *-summary.json
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const files = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const target = files[0];

function summarize(file) {
  const j = JSON.parse(readFileSync(file, 'utf8'));
  const tests = [];
  for (const suite of j.testResults ?? []) {
    for (const t of suite.assertionResults ?? []) {
      tests.push({ full: t.fullName ?? t.title ?? '', status: t.status, file: suite.name });
    }
  }
  const counts = { total: tests.length, passed: 0, failed: 0, pending: 0, todo: 0 };
  for (const t of tests) {
    if (t.status === 'passed') counts.passed++;
    else if (t.status === 'failed') counts.failed++;
    else if (t.status === 'pending') counts.pending++;
    else if (t.status === 'todo') counts.todo++;
  }
  const failed = tests.filter((t) => t.status === 'failed').map((t) => ({ name: t.full, file: path.basename(t.file) }));
  return { file: path.basename(file), counts, failed };
}

const summaries = files.map(summarize);
const out = summaries.length === 1 ? summaries[0] : { runs: summaries };
const outPath = target.replace(/\.json$/, '-summary.json');
writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(out, null, 2));
console.log('summary →', outPath);
