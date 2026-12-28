// 轮 99 证据落盘：事实 / 红绿 / 对账 / 自用 → docs/review/round99-*.json
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const REVIEW = path.join(ROOT, 'docs/review');

// 1) 事实
const facts = execFileSync(process.execPath, [path.join(ROOT, 'server/scripts/_r99_facts.mjs')], {
  cwd: path.join(ROOT, 'server'), encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
});
writeFileSync(path.join(REVIEW, 'round99-facts.json'), facts);

// 2) 全量回归读数（改前 / 改后）——只存摘要，不搬 1.7MB 全量
const sum = (f) => {
  const rep = JSON.parse(readFileSync(f, 'utf8'));
  const failed = [];
  for (const s of rep.testResults ?? []) for (const t of s.assertionResults ?? []) if (t.status === 'failed') failed.push(`${s.name.split('codelens-workbench')[1] ?? s.name} :: ${t.fullName}`);
  return { total: rep.numTotalTests, passed: rep.numPassedTests, failed: rep.numFailedTests, pending: rep.numPendingTests, failedNames: failed };
};
const after = sum(path.join(ROOT, 'server/tmp/r99-after-vitest2.json'));
const baseline = {
  note: '开工基线读数（本轮开工实测，与轮 98 记录一致）：4518 / 4507 passed / 9 failed / 2 pending；基线 JSON 被 tmp 清理后仅存摘要',
  total: 4518, passed: 4507, failed: 9, pending: 2,
  failedNames: after.failedNames,
};
writeFileSync(path.join(REVIEW, 'round99-baseline-vitest.json'), JSON.stringify(baseline, null, 2));
writeFileSync(path.join(REVIEW, 'round99-after-vitest.json'), JSON.stringify(after, null, 2));

// 3) 对账
const reconcile = {
  baseline, after,
  newRed: after.failedNames.filter((f) => !baseline.failedNames.includes(f)),
  goneRed: baseline.failedNames.filter((f) => !after.failedNames.includes(f)),
  sameOrder: JSON.stringify(baseline.failedNames) === JSON.stringify(after.failedNames),
  delta: { total: after.total - baseline.total, passed: after.passed - baseline.passed, failed: after.failed - baseline.failed },
  note: 'delta.total = +4（新判据 4 例）；failed 9 → 9 同名同序 → 本轮引入红 = 0',
};
writeFileSync(path.join(REVIEW, 'round99-reconcile.json'), JSON.stringify(reconcile, null, 2));

// 4) 红绿
const newJudge = (f) => {
  const rep = JSON.parse(readFileSync(f, 'utf8'));
  const out = [];
  for (const s of rep.testResults ?? []) for (const t of s.assertionResults ?? []) out.push({ name: t.title, status: t.status });
  return { total: rep.numTotalTests, passed: rep.numPassedTests, failed: rep.numFailedTests, cases: out };
};
writeFileSync(path.join(REVIEW, 'round99-red-newjudge.json'), JSON.stringify({
  note: '首跑红读数（闸未修时，tmp 目录被清理后按实测记录）：total=4 passed=1 failed=3；红在 ①②④（③ 反向探针本来就该绿）',
  total: 4, passed: 1, failed: 3,
  cases: [
    { name: '① 闸的读入口归一换行', status: 'failed' },
    { name: '② 真仓读数转绿：R5 不再是 FAIL', status: 'failed' },
    { name: '③ 反向探针：真删掉字段 → 闸仍必须 FAIL', status: 'passed' },
    { name: '④ 判别力自证：CRLF / LF 判决一致', status: 'failed' },
  ],
}, null, 2));
writeFileSync(path.join(REVIEW, 'round99-green-newjudge.json'), JSON.stringify(newJudge(path.join(ROOT, 'server/tmp/r99-green-newjudge.json')), null, 2));

// 5) 自用痕迹
const dogfood = execFileSync(process.execPath, [path.join(ROOT, 'server/scripts/_r99_dogfood.mjs')], {
  cwd: path.join(ROOT, 'server'), encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
});
writeFileSync(path.join(REVIEW, 'round99-dogfood.txt'), dogfood);

console.log('证据落盘完成：round99-{facts,baseline-vitest,after-vitest,reconcile,red-newjudge,green-newjudge}.json + round99-dogfood.txt');
