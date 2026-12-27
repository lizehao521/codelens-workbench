// R94 · 汇总 vitest JSON：总数 / 失败明细（文件 + 用例名）
import { readFileSync, writeFileSync } from 'node:fs';

const file = process.argv[2];
const out = process.argv[3];
const raw = JSON.parse(readFileSync(file, 'utf8'));

const numTotal = raw.numTotalTests ?? 0;
const numPassed = raw.numPassedTests ?? 0;
const numFailed = raw.numFailedTests ?? 0;
const numPending = raw.numPendingTests ?? 0;
const numTotalSuites = raw.numTotalTestSuites ?? 0;

const failed = [];
for (const suite of raw.testResults ?? []) {
  for (const a of suite.assertionResults ?? []) {
    if (a.status === 'failed') {
      failed.push({
        file: suite.name.replace(/^.*server[\\/]/, 'server/'),
        name: a.fullName ?? a.title,
        msg: (a.failureMessages ?? []).join('\n').split('\n').slice(0, 6).join(' | '),
      });
    }
  }
}

const summary = {
  file,
  numTotalTests: numTotal,
  numPassedTests: numPassed,
  numFailedTests: numFailed,
  numPendingTests: numPending,
  numTotalTestSuites: numTotalSuites,
  failedCount: failed.length,
  failed,
};

if (out) writeFileSync(out, JSON.stringify(summary, null, 2));
console.log(JSON.stringify({
  numTotalTests: numTotal,
  numPassedTests: numPassed,
  numFailedTests: numFailed,
  numPendingTests: numPending,
  failedCount: failed.length,
}, null, 2));
for (const f of failed) console.log('FAIL | ' + f.file + ' | ' + f.name);
