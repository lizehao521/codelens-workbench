#!/usr/bin/env node
/**
 * CI 门禁聚合脚本 —— 供包 4/5/6 复用的统一入口。
 *
 * 现状（轮 9 · R9-C6 正名）：**本脚本没有被任何工作流调用**。真正跑在 CI 里的
 * 是 `.github/workflows/ci.yml`（static / server-gates / client-test …）与
 * `nightly.yml`；两者的门禁清单已与本文件的 GATES 分叉（ci.yml 另有
 * check-arch-drift / check-eval-config / check-suite-floor / check-task-metadata /
 * check-runtime-view / check-terminal-returns / test:ci-guards 等）。
 * 本脚本只作**本地可选**的全量聚合入口：不要把它的 GATES 当成 CI 的合同清单。
 *
 * 用法：
 *   node scripts/ci-aggregate.mjs           # 全跑：typecheck + test + mutation + e2e
 *   node scripts/ci-aggregate.mjs --only=mutation,typecheck
 *   node scripts/ci-aggregate.mjs --junit-dir=/tmp/junit
 *
 * 聚合策略：
 *   - 并行跑独立门禁，串行跑有依赖的门禁
 *   - 汇总所有 JUnit XML 到 --junit-dir（默认 ./junit-report）
 *   - 任一门禁失败 → 非零退出码，CI 红
 *   - 门禁阈值可通过环境变量覆盖
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, copyFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? '').slice(`--${k}=`.length) || undefined;

const ONLY = arg('only')?.split(',').map(s => s.trim()) ?? [];
const JUNIT_DIR = resolve(ROOT, arg('junit-dir') ?? 'junit-report');

const GATES = [
  {
    id: 'typecheck',
    name: 'TypeScript 类型检查',
    cmd: 'npm run typecheck',
    cwd: 'server',
    junit: 'typecheck-report.xml',
    // vitest --reporter=junit --outputFile=...
    convertJunit: (stdout, stderr, code) => ({ ok: code === 0, stdout, stderr }),
  },
  {
    id: 'test',
    name: '单元/集成测试',
    cmd: 'npm run test',
    cwd: 'server',
    junit: 'test-report.xml',
  },
  {
    id: 'mutation',
    name: '变异测试',
    cmd: `npm run check:mutation -- --min-score=${process.env.MUTATION_MIN_SCORE ?? 80} --min-killed=${process.env.MUTATION_MIN_KILLED ?? 90} --junit=mutation-report.xml`,
    cwd: 'server',
    junit: 'mutation-report.xml',
  },
  {
    id: 'e2e',
    name: 'Playwright E2E',
    cmd: 'npm run test:e2e',
    cwd: 'client',
    junit: 'e2e-report.xml',
  },
  {
    id: 'coverage-floor',
    name: '覆盖率地板',
    cmd: 'npm run check:coverage-floor',
    cwd: 'server',
    junit: 'coverage-floor-report.xml',
  },
  {
    id: 'file-size',
    name: '文件尺寸棘轮',
    cmd: 'npm run check:file-size',
    cwd: 'server',
    junit: 'file-size-report.xml',
  },
  {
    id: 'tool-contract',
    name: '工具契约一致性',
    cmd: 'npm run check:tool-contract',
    cwd: 'server',
    junit: 'tool-contract-report.xml',
  },
];

function runGate(gate) {
  const cwd = join(ROOT, gate.cwd);
  console.log(`\n[GATE] ${gate.name} (${gate.id})`);
  console.log(`       cwd: ${cwd}`);
  console.log(`       cmd: ${gate.cmd}`);

  const start = Date.now();
  const result = spawnSync(gate.cmd, {
    cwd,
    encoding: 'utf8',
    timeout: 300_000,
    shell: true,
    env: { ...process.env, FORCE_COLOR: '1' },
  });
  const elapsed = (Date.now() - start) / 1000;

  const ok = result.status === 0;
  console.log(`       ${ok ? '✓ PASS' : '✗ FAIL'} (${elapsed.toFixed(1)}s)`);
  if (result.stdout) console.log(`       stdout: ${result.stdout.slice(0, 500)}`);
  if (result.stderr) console.error(`       stderr: ${result.stderr.slice(0, 500)}`);

  return { ...gate, ok, elapsed, stdout: result.stdout, stderr: result.stderr, code: result.status };
}

function collectJUnit(gate, junitDir) {
  const src = join(ROOT, gate.cwd, gate.junit);
  if (existsSync(src)) {
    const dst = join(junitDir, `${gate.id}-${gate.junit}`);
    copyFileSync(src, dst);
    console.log(`       [JUnit] ${src} → ${dst}`);
    return true;
  }
  return false;
}

async function main() {
  // 创建 JUnit 输出目录
  mkdirSync(JUNIT_DIR, { recursive: true });
  console.log(`[CI-AGGREGATE] JUnit 输出目录: ${JUNIT_DIR}`);

  // 过滤要跑的门禁
  const selected = ONLY.length > 0
    ? GATES.filter(g => ONLY.includes(g.id))
    : GATES;

  if (selected.length === 0) {
    console.error(`[ERR] --only 指定的门禁不存在: ${ONLY.join(', ')}`);
    process.exit(2);
  }

  console.log(`[CI-AGGREGATE] 选中门禁: ${selected.map(g => g.id).join(', ')}`);

  // 执行门禁（有依赖的串行，独立的可并行；这里简化为串行，保证日志清晰）
  const results = [];
  let anyFailed = false;

  for (const gate of selected) {
    const result = runGate(gate);
    results.push(result);
    if (!result.ok) anyFailed = true;
    collectJUnit(gate, JUNIT_DIR);
  }

  // 汇总
  console.log('\n[CI-AGGREGATE] 门禁汇总:');
  for (const r of results) {
    console.log(`  ${r.ok ? '✓' : '✗'} ${r.name} (${r.id}) — ${r.elapsed.toFixed(1)}s`);
  }

  // 生成聚合 JUnit
  const aggregateXml = generateAggregateJUnit(results);
  const aggregatePath = join(JUNIT_DIR, 'aggregate-report.xml');
  const { writeFileSync } = await import('node:fs');
  writeFileSync(aggregatePath, aggregateXml, 'utf8');
  console.log(`[CI-AGGREGATE] 聚合报告: ${aggregatePath}`);

  if (anyFailed) {
    console.error('\n[CI-AGGREGATE] 存在失败门禁，CI 判定为红');
    process.exit(1);
  }

  console.log('\n[CI-AGGREGATE] 所有门禁通过，CI 绿 ✓');
}

function generateAggregateJUnit(results) {
  const timestamp = new Date().toISOString();
  const total = results.length;
  const failures = results.filter(r => !r.ok).length;
  const time = results.reduce((sum, r) => sum + r.elapsed, 0);

  let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
  xml += `<testsuite name="ci-aggregate" tests="${total}" failures="${failures}" timestamp="${timestamp}" hostname="ci" time="${time.toFixed(3)}">\n`;
  xml += `  <properties>\n`;
  xml += `    <property name="ci_aggregate_version" value="1.0"/>\n`;
  xml += `  </properties>\n`;

  for (const r of results) {
    xml += `  <testcase name="${escapeXml(r.name)}" classname="ci.gate.${escapeXml(r.id)}" time="${r.elapsed.toFixed(3)}">\n`;
    if (!r.ok) {
      const msg = r.stderr || r.stdout || 'Gate failed';
      xml += `    <failure message="${escapeXml(msg.slice(0, 200))}">${escapeXml(msg.slice(0, 1000))}</failure>\n`;
    }
    xml += `  </testcase>\n`;
  }
  xml += `</testsuite>\n`;
  return xml;
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

main().catch(err => {
  console.error('[CI-AGGREGATE] 致命错误:', err);
  process.exit(2);
});