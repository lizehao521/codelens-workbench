#!/usr/bin/env node
/**
 * gate-debt.mjs — gate 债务只读台账 · 轮 56 · R56-C2（对标差距 5）。
 *
 * 用法（cwd=仓库根）：
 *   node scripts/review/cross-review.mjs --gate --json docs/review/round56-gate-probe.json
 *   node scripts/review/gate-debt.mjs --report docs/review/round56-gate-probe.json --out docs/review/gate-debt.json
 *   node scripts/review/gate-debt.mjs --report <报告.json> --compare <上一份台账.json> --json
 *   node scripts/review/gate-debt.mjs --reconcile --report <本轮 probe.json> [--ledger docs/review/gate-debt.json] [--json]   # 只读对账（R57-C1）
 *   node scripts/review/gate-debt.mjs --coverage [--manifest docs/review/repro/manifest.json] [--json]                        # 覆盖度（R57-C3）
 *   node scripts/review/gate-debt.mjs --check      # 自检（schema / 只读口径）
 *
 * 口径：
 *   - **只读**：台账不写 `scripts/review/review-baseline.json`
 *     （改基线 = 把存量回归合法化，须单独立辩论文档）；`--out` / `--ledger` 指向基线 → 拒绝（exit 2）。
 *   - **聚簇 = gate 自己的口径（rule+file）**：blocking 按 failOn（默认 P0,P1）标记；
 *     items 逐条保留（不丢、不折叠）。
 *   - **自动对账**：`--out` 已存在（或 `--compare` 指定）→ 与上一份快照算
 *     added / grown / shrunk / cleared；首次快照 → `compare.first = true`。
 *   - **只读对账（R57-C1）**：`--reconcile` 把台账与本轮读数比 → 0/0/0/0 = exit 0（无漂移）·
 *     有漂移 = exit 1（要人看）· 错 = exit 2；**不写台账**（刷新快照走 `--report --out`）。
 *   - **不改 gate 口径**：本工具消费报告，不参与 `cross-review --gate` 的通过/失败判定。
 *
 * 结构（行数棘轮 R9-RA-C8）：--reconcile / --coverage / --history / --snapshot 四个
 * 子命令分支在 `./lib/gate-debt-cli.mjs`；纯函数（schema / 构建 / 对账 / 覆盖度 / 历史）
 * 在 `./lib/gate-debt.mjs`；本文件只留参数解析 + 分发 + 默认「建台账」流程。
 *
 * 退出码：0 成功 / 1 对账有漂移（--reconcile） / 2 用法、读取错误或护栏拒绝
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEBT_SCHEMA,
  RECONCILE_SCHEMA,
  COVERAGE_SCHEMA,
  HISTORY_SCHEMA,
  compareDebt,
  buildGateDebt,
  reconcileDebt,
  buildDebtCoverage,
  buildDebtHistory,
  checkDebtCoverageSelf,
} from './lib/gate-debt.mjs';
// R112-C1：lib 其余 4 个纯函数的行为自检（此前只验 typeof 存在）。
import { runGateDebtSelfChecks } from './lib/gate-debt-selfcheck.mjs';
import { handleReconcile, handleCoverage, handleHistory, handleSnapshot } from './lib/gate-debt-cli.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const BASELINE_PATH = resolve(ROOT, 'scripts', 'review', 'review-baseline.json');

/**
 * 只读护栏（**单一实现**）：返回 true = 该路径允许写。
 * `--out` / `--compare` 与 `--check` 都调它，防止自检验的是影子逻辑。
 */
function writableTarget(absPath) {
  return absPath !== BASELINE_PATH;
}

function parseArgs(argv) {
  const a = { report: null, out: 'docs/review/gate-debt.json', compare: null, json: false, check: false, reconcile: false, ledger: null, manifest: null, coverage: false, snapshot: false, history: false, historyDir: null, help: false };
  for (let i = 0; i < argv.length; i++) {
    const s = argv[i];
    if (s === '--report') a.report = argv[++i];
    else if (s === '--out') a.out = argv[++i];
    else if (s === '--compare') a.compare = argv[++i];
    else if (s === '--json') a.json = true;
    else if (s === '--check') a.check = true;
    else if (s === '--reconcile') a.reconcile = true;
    else if (s === '--ledger') a.ledger = argv[++i];
    else if (s === '--manifest') a.manifest = argv[++i];
    else if (s === '--coverage') a.coverage = true;
    else if (s === '--snapshot') a.snapshot = true;
    else if (s === '--history') a.history = true;
    else if (s === '--history-dir') a.historyDir = argv[++i];
    else if (s === '--help' || s === '-h') a.help = true;
    else {
      console.error(`未知参数: ${s}`);
      process.exit(2);
    }
  }
  return a;
}

function abs(p) {
  return isAbsolute(p) ? resolve(p) : resolve(ROOT, p);
}

/** 仓库相对显示路径（出仓 → 原样绝对路径）。 */
function displayPath(p) {
  const rel = relative(ROOT, p).replace(/\\/g, '/');
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) return p;
  return rel;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('用法: node scripts/review/gate-debt.mjs --report <cross-review --gate --json 报告> [--out docs/review/gate-debt.json] [--compare <上一份台账>] [--json] | --reconcile --report <本轮 probe> [--ledger docs/review/gate-debt.json] [--json] | --coverage [--manifest docs/review/repro/manifest.json] [--ledger docs/review/gate-debt.json] [--json] | --snapshot --report <本轮 probe> [--history-dir docs/review/gate-debt-history] | --history [--history-dir docs/review/gate-debt-history] [--json] | --check');
    return;
  }
  if (args.check) {
    // R58-C5 维修：原 --check 只打印一句 [OK] 就 return（恒真自检 = 假绿）。
    // 现在验三件**真实存在**的东西：schema 常量命名与互异、lib 导出面、只读护栏的判定结果。
    // 任何一项不符 → exit 2（与用法错误同码），CI 才敢把它当判据用。
    const problems = [];
    const schemas = { DEBT_SCHEMA, RECONCILE_SCHEMA, COVERAGE_SCHEMA, HISTORY_SCHEMA };
    for (const [k, v] of Object.entries(schemas)) {
      if (typeof v !== 'string' || !/^codelens-[a-z0-9-]+\/v\d+$/.test(v)) problems.push(`${k}=${JSON.stringify(v)} 不符 schema 命名（应 codelens-*/vN)`);
    }
    if (new Set(Object.values(schemas)).size !== Object.keys(schemas).length) problems.push('四个 schema 常量存在重复（复制粘贴后未改）');
    for (const [name, fn] of Object.entries({ buildGateDebt, compareDebt, reconcileDebt, buildDebtCoverage, buildDebtHistory, checkDebtCoverageSelf })) {
      if (typeof fn !== 'function') problems.push(`${name} 未从 lib/gate-debt.mjs 导出`);
    }
    // R111-C1：自检不再只验函数名存在，还用合成夹具实跑 buildDebtCoverage 全量口径。
    problems.push(...checkDebtCoverageSelf());
    // R112-C1：其余 4 个纯函数（compareDebt / reconcileDebt / buildDebtHistory /
    // snapshotFileName）此前只有 typeof —— 现补行为夹具（对账四类计数 / 只读对账
    // 不得恒 unchanged / 单份快照不得编造 trend / 文件名不得含冒号）。
    problems.push(...runGateDebtSelfChecks());
    // 护栏验的是**同一实现**（writableTarget），不是影子逻辑：护栏被改成恒 true 时这里必红。
    if (writableTarget(BASELINE_PATH)) problems.push('只读护栏失效：writableTarget(baseline) 返回 true');
    if (!writableTarget(resolve(ROOT, 'docs', 'review', 'gate-debt.json'))) problems.push('只读护栏过宽：普通台账路径被判为不可写');
    if (problems.length) {
      console.error(`[FAIL] gate 债务台账自检：${problems.length} 处不合规\n  ${problems.join('\n  ')}`);
      process.exit(2);
    }
    console.log(`[OK] gate 债务台账自检通过：schema ${DEBT_SCHEMA}（4 个常量命名合规且互异）/ 6 个 lib 导出齐 / 只读护栏对 baseline 生效、对普通台账放行 / 全量口径自检（ratio=1 时 allRatio=0 裸奔不掩盖）/ 行为自检四项（对账自检 四类差异各自计数 / 只读对账自检 不得恒 unchanged / 历史自检 单份快照不编造 trend / 快照文件名自检 冒号与点替换为 -）`);
    return;
  }
  // 子命令分发：流程编排与渲染在 lib/gate-debt-cli.mjs（ctx 注入路径工具）。
  const cliCtx = { abs, displayPath, BASELINE_PATH };
  if (args.reconcile) return handleReconcile(args, cliCtx);
  if (args.coverage) return handleCoverage(args, cliCtx);
  if (args.history) return handleHistory(args, cliCtx);
  if (args.snapshot) return handleSnapshot(args, cliCtx);

  // ── 默认流程：本轮 probe → 债务台账 → 与上一份快照自动对账 → 写 --out ─────
  if (!args.report) {
    console.error('缺少 --report <cross-review --gate --json 的报告>（或 --check / --help）');
    process.exit(2);
  }
  let report;
  try {
    report = JSON.parse(readFileSync(abs(args.report), 'utf8'));
  } catch (err) {
    console.error(`[ERR] 读取报告失败 ${args.report}: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  }
  const built = buildGateDebt(report);
  if (!built.ok) {
    console.error(`[ERR] 报告里没有 gate 结果（缺 gate.regressions · ${built.reason}）—— 先跑 cross-review.mjs --gate --json <报告>`);
    process.exit(2);
  }

  const outAbs = abs(args.out);
  if (!writableTarget(outAbs)) {
    console.error('[拒绝] --out 指向 review-baseline.json：台账只读，绝不改基线（改基线 = 把存量回归合法化，须单独立辩论文档）');
    process.exit(2);
  }
  if (args.compare && !writableTarget(abs(args.compare))) {
    console.error('[拒绝] --compare 指向 review-baseline.json：基线不是债务台账');
    process.exit(2);
  }

  const prevPath = args.compare ? abs(args.compare) : existsSync(outAbs) ? outAbs : null;
  let compare = { prev: null, first: true };
  if (prevPath && existsSync(prevPath)) {
    try {
      const prev = JSON.parse(readFileSync(prevPath, 'utf8'));
      const c = compareDebt(prev, built.debt);
      compare = c.ok
        ? { prev: displayPath(prevPath), counts: c.counts, added: c.added, grown: c.grown, shrunk: c.shrunk, cleared: c.cleared }
        : { prev: displayPath(prevPath), error: c.reason };
    } catch {
      compare = { prev: displayPath(prevPath), error: 'read-failed' };
    }
  }
  const debt = { ...built.debt, compare };

  mkdirSync(dirname(outAbs), { recursive: true });
  writeFileSync(outAbs, JSON.stringify(debt, null, 2) + '\n');

  if (args.json) {
    console.log(JSON.stringify(debt, null, 2));
    return;
  }
  const sev = Object.entries(debt.totals.bySeverity).map(([k, v]) => `${k} ${v}`).join(' / ');
  console.log(`gate 债务台账：${debt.totals.regressions} 条回归 / ${debt.totals.blocking} 阻断（${sev || '无'}）→ ${displayPath(outAbs)}`);
  for (const r of debt.byRule.slice(0, 8)) {
    console.log(`  ${r.blocking > 0 ? '[阻断]' : '      '} ${r.rule.padEnd(26)} ${String(r.count).padStart(3)} 条  +${r.delta}`);
  }
  if (compare.first) console.log('（首次快照：无上一份可对账）');
  else if (compare.counts) {
    const c = compare.counts;
    console.log(`对账（上一份 ${compare.prev}）：新增 ${c.added} / 增长 ${c.grown} / 缩小 ${c.shrunk} / 清零 ${c.cleared}`);
  } else console.log(`对账：上一份不可用（${compare.error || 'unknown'}）`);
  console.log('（只读台账：不改 gate 口径、不写 review-baseline.json）');
}

main();
