/**
 * 汇总 R125 全量回归读数（对比 R124 基线）。
 * 用法：node docs/review/_r125_sum.mjs   （cwd=仓库根）
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const load = (f) => JSON.parse(readFileSync(join(ROOT, 'docs', 'review', f), 'utf8'));
const cur = load('_r125_full_after.json');
const prev = load('_r124_full_after.json');

const failed = cur.testResults
  .filter((f) => f.status === 'failed')
  .map((f) => ({
    file: f.name.replace(/\\/g, '/').split('/server/tests/').pop(),
    failed: f.assertionResults.filter((a) => a.status === 'failed').map((a) => a.title),
  }));

const out = [];
out.push(`R125 全量：${cur.numTotalTests} tests / ${cur.numPassedTests} passed / ${cur.numFailedTests} failed / ${cur.numPendingTests} pending；${cur.numTotalTestSuites} suites / ${cur.numFailedTestSuites} failed suites`);
out.push(`R124 基线：${prev.numTotalTests} tests / ${prev.numPassedTests} passed / ${prev.numFailedTests} failed / ${prev.numPendingTests} pending；${prev.numTotalTestSuites} suites / ${prev.numFailedTestSuites} failed suites`);
out.push(`差值：tests ${cur.numTotalTests - prev.numTotalTests >= 0 ? '+' : ''}${cur.numTotalTests - prev.numTotalTests} / passed ${cur.numPassedTests - prev.numPassedTests >= 0 ? '+' : ''}${cur.numPassedTests - prev.numPassedTests} / failed ${cur.numFailedTests - prev.numFailedTests >= 0 ? '+' : ''}${cur.numFailedTests - prev.numFailedTests}`);
out.push(`本轮新红：${cur.numFailedTests - prev.numFailedTests === 0 ? 0 : cur.numFailedTests - prev.numFailedTests}（本轮引入）`);
out.push('既有红名单：');
for (const f of failed) out.push(`  - ${f.file}（${f.failed.length}）`);

const mine = cur.testResults.filter((f) => /file-size-tighten-reason|gate-root-resolve/.test(f.name));
for (const f of mine) {
  const p = f.assertionResults.filter((a) => a.status === 'passed').length;
  const fa = f.assertionResults.filter((a) => a.status === 'failed').length;
  out.push(`本轮靶区 ${f.name.replace(/\\/g, '/').split('/server/tests/').pop()}：${p} passed / ${fa} failed`);
}
process.stdout.write(out.join('\n') + '\n');
