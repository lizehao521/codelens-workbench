/** R127 辅助：跑 vitest（JSON reporter）并把失败明细 + stdout 尾写进结果文件。用法：node docs/review/_r127_run.mjs <相对server的测试路径> <结果名> */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT_ARG = process.argv.find((a) => a.startsWith('--root='));
const ROOT = ROOT_ARG ? path.resolve(ROOT_ARG.slice('--root='.length)) : path.resolve(HERE, '../..');
const test = process.argv[2];
const name = process.argv[3] ?? 'run';
const vitest = path.join(ROOT, 'server', 'node_modules', 'vitest', 'vitest.mjs');
const jsonRel = `docs/review/_r127_${name}.json`;
const jsonAbs = path.join(ROOT, jsonRel);
const r = spawnSync(process.execPath, [vitest, 'run', test, '--reporter=json', `--outputFile=${jsonAbs}`], {
  cwd: path.join(ROOT, 'server'),
  encoding: 'utf8',
  timeout: 1200000,
});
const lines = [`exit=${r.status}`, `test=${test}`, '--- stdout tail ---', (r.stdout ?? '').split('\n').slice(-8).join('\n')];
try {
  const j = JSON.parse(readFileSync(jsonAbs, 'utf8'));
  lines.push(`tests=${j.numTotalTests} passed=${j.numPassedTests} failed=${j.numFailedTests} suites=${j.numTotalTestSuites} failedSuites=${j.numFailedTestSuites}`);
  for (const f of j.testResults) {
    for (const a of f.assertionResults) {
      if (a.status === 'failed') {
        lines.push(`FAIL ${path.basename(f.name)} :: ${a.title}`);
        const msg = (a.failureMessages ?? []).join('\n').split('\n').slice(0, 6).join('\n');
        lines.push(msg);
      }
    }
  }
} catch (e) {
  lines.push('JSON 读取失败: ' + e.message);
}
writeFileSync(path.join(ROOT, 'docs', 'review', `_r127_${name}.txt`), lines.join('\n') + '\n', 'utf8');
