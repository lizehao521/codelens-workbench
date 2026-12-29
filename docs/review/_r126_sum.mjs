/** R126 汇总：读全量 vitest JSON 报告，报「本轮新红 = 0」与既有红名单。 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// R127-C1（来源 R126-C4）：锚定脚本位置 + --root= 覆盖，不再依赖 cwd。
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT_ARG = process.argv.find((a) => a.startsWith('--root='));
const ROOT = ROOT_ARG ? path.resolve(ROOT_ARG.slice('--root='.length)) : path.resolve(HERE, '../..');
const j = JSON.parse(readFileSync(path.join(ROOT, 'docs', 'review', '_r126_full_after.json'), 'utf8'));

const failed = [];
for (const f of j.testResults) {
  for (const a of f.assertionResults) {
    if (a.status === 'failed') failed.push({ file: path.basename(f.name), title: a.title });
  }
}
const byFile = {};
for (const f of failed) byFile[f.file] = (byFile[f.file] ?? 0) + 1;

console.log(
  `全量：${j.numTotalTests} tests｜passed ${j.numPassedTests}｜failed ${j.numFailedTests}｜pending ${j.numPendingTests}`,
);
console.log(`suites：${j.numTotalTestSuites} 总｜${j.numFailedTestSuites} failed`);
console.log(`既有红名单（${failed.length} 条 / ${Object.keys(byFile).length} 文件）：`);
for (const [file, n] of Object.entries(byFile)) console.log(`  ${file}：${n}`);
console.log(`\n本轮新判据 r124-probe-tighten-reason.test.ts 是否全 passed：`);
for (const f of j.testResults) {
  if (f.name.includes('r124-probe-tighten-reason')) {
    const st = f.assertionResults.map((a) => `${a.status}:${a.title.slice(0, 24)}`);
    for (const s of st) console.log(`  ${s}`);
  }
}
