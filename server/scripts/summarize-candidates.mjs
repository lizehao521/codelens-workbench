#!/usr/bin/env node
/**
 * summarize-candidates.mjs — M1 红名单机械化（NEW20）。
 *
 * 唯一数据源：server/tmp/cand-report.json（vitest --reporter=json 产物）。
 * 严禁手抄：报告里的每个数字都从 JSON 计算，并在页眉给出 JSON 的 sha256 前缀，
 * 便于复核「这份表对应哪次测试运行」。
 *
 * 用法：
 *   node scripts/summarize-candidates.mjs                 # markdown（默认）
 *   node scripts/summarize-candidates.mjs --json          # 机器可读
 *   node scripts/summarize-candidates.mjs --strict        # 存在失败或 NO_TEST 时 exit 1
 *   node scripts/summarize-candidates.mjs --file other.json
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const argValue = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const reportPath = path.resolve(serverRoot, argValue('--file') ?? 'tmp/cand-report.json');

if (!existsSync(reportPath)) {
  console.error(`[cand-report] 找不到 ${reportPath}；先跑 npm run test:candidates:json`);
  process.exit(2);
}

const raw = readFileSync(reportPath, 'utf8');
const report = JSON.parse(raw);
const suites = Array.isArray(report.testResults) ? report.testResults : [];
const sha = createHash('sha256').update(raw).digest('hex').slice(0, 16);

const rows = suites.map((suite) => {
  const assertions = Array.isArray(suite.assertionResults) ? suite.assertionResults : [];
  const failed = assertions.filter((a) => a.status === 'failed');
  const messages = failed.flatMap((a) => (Array.isArray(a.failureMessages) ? a.failureMessages : []));
  const firstFailure = (messages[0] || suite.message || '').split('\n').find((line) => line.trim()) || '';
  const file = path.relative(serverRoot, suite.name ?? '').replace(/\\/g, '/');
  const status = assertions.length === 0 ? 'NO_TEST' : failed.length > 0 || suite.status === 'failed' ? 'FAIL' : 'PASS';
  return { file, status, tests: assertions.length, failed: failed.length, firstFailure: firstFailure.slice(0, 160) };
});
rows.sort((a, b) => (a.status === 'PASS' ? 1 : 0) - (b.status === 'PASS' ? 1 : 0) || a.file.localeCompare(b.file));

const summary = {
  source: reportPath,
  sourceSha256: sha,
  suites: rows.length,
  passed: rows.filter((r) => r.status === 'PASS').length,
  failed: rows.filter((r) => r.status === 'FAIL').length,
  noTest: rows.filter((r) => r.status === 'NO_TEST').length,
  rows,
};

// ── 棘轮模式（A-1）：存量封顶，只许缩不许涨 ──────────────────────────────
// 为什么不是 --strict：今天 FAIL=3 / NO_TEST=9 是存量，直接 strict 会让闸从诞生起
// 就红、结局是被关掉（与 file-size 棘轮同一教训）。棘轮语义 = 记下今天的数，
// 只在新数变大时判红。
if (argv.includes('--write-baseline')) {
  const baselinePath = path.resolve(serverRoot, 'scripts/candidates-baseline.json');
  writeFileSync(
    baselinePath,
    JSON.stringify({ failed: summary.failed, noTest: summary.noTest, recordedAt: new Date().toISOString(), sourceSha256: sha }, null, 2) + '\n',
    'utf8',
  );
  console.log(`[cand-report] 已记录棘轮基线：FAIL=${summary.failed} NO_TEST=${summary.noTest}`);
  process.exit(0);
}

if (argv.includes('--ratchet')) {
  const baselinePath = path.resolve(serverRoot, 'scripts/candidates-baseline.json');
  if (!existsSync(baselinePath)) {
    console.error(`[cand-report] 缺棘轮基线 ${baselinePath}；先跑 --write-baseline`);
    process.exit(2);
  }
  const base = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const worse = [];
  if (summary.failed > base.failed) worse.push(`FAIL ${base.failed} → ${summary.failed}`);
  if (summary.noTest > base.noTest) worse.push(`NO_TEST ${base.noTest} → ${summary.noTest}`);
  if (worse.length > 0) {
    console.error(`[cand-report] 棘轮越线：${worse.join('；')}`);
    process.exit(1);
  }
  console.log(`[cand-report] 棘轮达标：FAIL=${summary.failed}≤${base.failed} NO_TEST=${summary.noTest}≤${base.noTest}`);
  process.exit(0);
}

if (argv.includes('--json')) {
  console.log(JSON.stringify(summary, null, 2));
} else {
  console.log(`# 候选红名单（机械渲染）`);
  console.log(`\n> 数据源：\`${path.relative(serverRoot, reportPath).replace(/\\/g, '/')}\` · sha256:${sha}`);
  console.log(`> suites=${summary.suites} · PASS=${summary.passed} · FAIL=${summary.failed} · NO_TEST=${summary.noTest}\n`);
  console.log('| 文件 | 状态 | 用例数 | 失败 | 首条失败 |');
  console.log('|---|---|---:|---:|---|');
  for (const row of rows) console.log(`| ${row.file} | ${row.status} | ${row.tests} | ${row.failed} | ${row.firstFailure.replace(/\|/g, '\\|')} |`);
}

const bad = summary.failed + summary.noTest;
if (argv.includes('--strict') && bad > 0) {
  console.error(`[cand-report] strict：${bad} 个套件失败或无测试（见上表）`);
  process.exit(1);
}
