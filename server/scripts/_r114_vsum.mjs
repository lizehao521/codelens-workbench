/**
 * 轮 114：从 vitest JSON 报告里提取失败用例名单（与轮 113 基线同名同类比对用）。
 * 运行：node server/scripts/_r114_vsum.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const report = JSON.parse(readFileSync(path.join(ROOT, 'docs/review/round114-vitest.json'), 'utf8'));

const failed = [];
for (const f of report.testResults ?? []) {
  for (const a of f.assertionResults ?? []) {
    if (a.status === 'failed') {
      failed.push({
        file: path.relative(ROOT, f.name).replace(/\\/g, '/'),
        title: a.fullName ?? a.title,
      });
    }
  }
}

failed.sort((a, b) => `${a.file}${a.title}`.localeCompare(`${b.file}${b.title}`));

const out = {
  files: report.numTotalTestSuites,
  tests: {
    total: report.numTotalTests,
    passed: report.numPassedTests,
    failed: report.numFailedTests,
    pending: report.numPendingTests,
  },
  failedCount: failed.length,
  failed,
};
writeFileSync(path.join(ROOT, 'docs/review/round114-vitest-summary.json'), `${JSON.stringify(out, null, 2)}\n`, 'utf8');
console.log(JSON.stringify(out, null, 1));
