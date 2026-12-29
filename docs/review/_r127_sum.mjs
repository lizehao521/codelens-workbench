/** R127 基线/收口汇总：读全量 vitest JSON，报既有红名单与本轮判据状态。用法：node docs/review/_r127_sum.mjs <json路径> */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT_ARG = process.argv.find((a) => a.startsWith('--root='));
const ROOT = ROOT_ARG ? path.resolve(ROOT_ARG.slice('--root='.length)) : path.resolve(HERE, '../..');
const OUT_ARG = process.argv.find((a) => a.startsWith('--out='));
const OUT = OUT_ARG ? path.resolve(OUT_ARG.slice('--out='.length)) : path.join(ROOT, 'docs', 'review', '_r127_sum_result.txt');
const file = process.argv[2] ?? path.join('docs', 'review', '_r127_full_before.json');
const j = JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const failed = [];
for (const f of j.testResults) {
  for (const a of f.assertionResults) if (a.status === 'failed') failed.push({ file: path.basename(f.name), title: a.title });
}
const byFile = {};
for (const f of failed) byFile[f.file] = (byFile[f.file] ?? 0) + 1;
console.log(`${file}：${j.numTotalTests} tests｜passed ${j.numPassedTests}｜failed ${j.numFailedTests}｜pending ${j.numPendingTests}`);
console.log(`suites：${j.numTotalTestSuites} 总｜${j.numFailedTestSuites} failed`);
console.log(`红名单（${failed.length} 条 / ${Object.keys(byFile).length} 文件）：`);
for (const [f, n] of Object.entries(byFile)) console.log(`  ${f}：${n}`);
for (const f of failed) console.log(`    - ${f.file} :: ${f.title}`);
for (const f of j.testResults) {
  if (f.name.includes('probe-root-anchor')) {
    console.log('本轮新判据 probe-root-anchor：');
    for (const a of f.assertionResults) console.log(`  ${a.status} ${a.title}`);
  }
}

// R127：stdout 被吞期间，同步落盘一份机器可读汇总。
const { writeFileSync } = await import('node:fs');
const outLines = [];
outLines.push(`${file}：${j.numTotalTests} tests｜passed ${j.numPassedTests}｜failed ${j.numFailedTests}｜pending ${j.numPendingTests}`);
outLines.push(`suites：${j.numTotalTestSuites} 总｜${j.numFailedTestSuites} failed`);
outLines.push(`红名单 ${failed.length} 条 / ${Object.keys(byFile).length} 文件：`);
for (const [f, n] of Object.entries(byFile)) outLines.push(`  ${f}：${n}`);
for (const f of failed) outLines.push(`    - ${f.file} :: ${f.title}`);
for (const f of j.testResults) {
  if (f.name.includes('probe-root-anchor')) {
    outLines.push('本轮新判据 probe-root-anchor：');
    for (const a of f.assertionResults) outLines.push(`  ${a.status} ${a.title}`);
  }
}
writeFileSync(OUT, outLines.join('\n') + '\n', 'utf8');
