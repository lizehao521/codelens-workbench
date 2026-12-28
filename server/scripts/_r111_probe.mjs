/**
 * 轮 111 · 诊断探针（只读）：gate-debt --check 自检闸的覆盖面缺口。
 * 读数：line counts / file-size-baseline 上限 / 现有 --check 输出 / 现有判据是否覆盖 --check 语义。
 */
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const rel = (p) => path.join(ROOT, p);
const lines = (p) => readFileSync(rel(p), 'utf8').split('\n').length;

const targets = [
  'scripts/review/gate-debt.mjs',
  'scripts/review/lib/gate-debt.mjs',
  'scripts/review/lib/gate-debt-cli.mjs',
];

const baselinePath = 'scripts/file-size-baseline.json';
let baseline = null;
if (existsSync(rel(baselinePath))) {
  try {
    baseline = JSON.parse(readFileSync(rel(baselinePath), 'utf8'));
  } catch (err) {
    baseline = { error: String(err) };
  }
}

const keyOf = (p) => p;
const baselineEntries = [];
if (baseline && typeof baseline === 'object') {
  const objs = baseline.files || baseline.entries || baseline.overrides || baseline;
  for (const [k, v] of Object.entries(objs || {})) {
    if (targets.some((t) => k === t || k.endsWith('/' + t) || t.endsWith(k))) {
      baselineEntries.push({ key: k, value: v });
    }
  }
}

const check = spawnSync(process.execPath, [rel('scripts/review/gate-debt.mjs'), '--check'], {
  cwd: ROOT,
  encoding: 'utf8',
  timeout: 60_000,
});

// 现有判据是否断言过 --check 的覆盖面（allRatio / 语义探针）
const testFiles = [
  'server/tests/scripts/gate-debt.test.ts',
  'server/tests/scripts/debt-coverage-all-scope.test.ts',
  'server/tests/scripts/gate-self-tests.test.ts',
  'server/tests/scripts/debt-coverage-cap.test.ts',
];
const testGrep = {};
for (const f of testFiles) {
  if (!existsSync(rel(f))) {
    testGrep[f] = 'missing';
    continue;
  }
  const src = readFileSync(rel(f), 'utf8');
  testGrep[f] = {
    mentionsCheckFlag: src.includes("'--check'") || src.includes('--check'),
    mentionsAllRatio: src.includes('allRatio'),
    mentionsSelfCheckCoverage: src.includes('coverageSelfCheck') || src.includes('selfCheckCoverage'),
  };
}

console.log(
  JSON.stringify(
    {
      lines: Object.fromEntries(targets.map((t) => [t, lines(t)])),
      baselineKeyShape: baseline ? Object.keys(baseline).slice(0, 8) : 'absent',
      baselineEntries,
      checkExit: check.status,
      checkStdout: check.stdout.trim(),
      checkMentions: {
        allRatio: check.stdout.includes('allRatio'),
        coverageProbe: check.stdout.includes('全量口径'),
        ratio: check.stdout.includes('ratio'),
      },
      testGrep,
    },
    null,
    2,
  ),
);
