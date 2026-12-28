/** R119：从 vitest JSON 生成 summary（与轮 118 同格式）。只读。 */
import { readFileSync, writeFileSync } from 'node:fs';

const [, , inPath, outPath] = process.argv;
const j = JSON.parse(readFileSync(inPath, 'utf8'));
const failedFiles = [];
for (const r of j.testResults ?? []) {
  if (r.status === 'failed') {
    const bad = (r.assertionResults ?? []).filter((a) => a.status === 'failed').map((a) => a.fullName);
    failedFiles.push({ file: r.name.replace(/^.*[\\/]server[\\/]/, ''), failures: bad });
  }
}
const summary = {
  numTotalTestSuites: j.numTotalTestSuites,
  numPassedTestSuites: j.numPassedTestSuites,
  numFailedTestSuites: j.numFailedTestSuites,
  numTotalTests: j.numTotalTests,
  numPassedTests: j.numPassedTests,
  numFailedTests: j.numFailedTests,
  numPendingTests: j.numPendingTests,
  failedFiles,
};
writeFileSync(outPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
console.log(JSON.stringify({ ...summary, failedFiles: failedFiles.map((f) => f.file) }, null, 2));
