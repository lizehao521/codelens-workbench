/**
 * gate-debt-cli.mjs — gate-debt.mjs 的四个子命令处理分支（从 CLI 主文件拆出）。
 *
 * 职责：只做「读输入 → 调 lib/gate-debt.mjs 纯函数 → 渲染输出」的流程编排，
 * 不改台账口径；台账/基线护栏（BASELINE_PATH 拒绝）在这里与主文件各留一份，
 * 语义一致（只读，绝不写 review-baseline.json）。
 *
 * ctx 形状：{ abs(p), displayPath(p), BASELINE_PATH }（由 CLI 主文件注入）。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  buildGateDebt,
  compareDebt,
  reconcileDebt,
  buildDebtCoverage,
  snapshotFileName,
  buildDebtHistory,
  RECONCILE_SCHEMA,
} from './gate-debt.mjs';

/** 读 JSON 文件；失败打印 stderr 并 exit 2。 */
function readJsonOrExit(pathAbs, label, displayPath) {
  try {
    return JSON.parse(readFileSync(pathAbs, 'utf8'));
  } catch (err) {
    console.error(`[ERR] 读取${label}失败 ${displayPath(pathAbs)}: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  }
}

/** --reconcile：台账 vs 本轮读数，只读对账（R57-C1）。0/0/0/0 = exit 0；漂移 = exit 1。 */
export function handleReconcile(args, ctx) {
  const { abs, displayPath, BASELINE_PATH } = ctx;
  const ledgerAbs = abs(args.ledger || 'docs/review/gate-debt.json');
  if (ledgerAbs === BASELINE_PATH) {
    console.error('[拒绝] --ledger 指向 review-baseline.json：基线不是债务台账（台账只读，绝不改基线）');
    process.exit(2);
  }
  if (!args.report) {
    console.error('缺少 --report <本轮 cross-review --gate --json 的报告>（--reconcile 需要本轮读数）');
    process.exit(2);
  }
  const report = readJsonOrExit(abs(args.report), '报告', displayPath);
  const built = buildGateDebt(report);
  if (!built.ok) {
    console.error(`[ERR] 报告里没有 gate 结果（缺 gate.regressions · ${built.reason}）—— 先跑 cross-review.mjs --gate --json <报告>`);
    process.exit(2);
  }
  const ledger = readJsonOrExit(ledgerAbs, '台账', displayPath);
  const r = reconcileDebt(ledger, built.debt);
  if (!r.ok) {
    console.error(`[ERR] 台账不可对账（${r.reason}）：${displayPath(ledgerAbs)}`);
    process.exit(2);
  }
  const result = {
    schema: RECONCILE_SCHEMA,
    checkedAt: new Date().toISOString(),
    ledger: displayPath(ledgerAbs),
    ledgerSnapshotAt: ledger.snapshotAt || null,
    report: displayPath(abs(args.report)),
    unchanged: r.unchanged,
    counts: r.counts,
    added: r.added,
    grown: r.grown,
    shrunk: r.shrunk,
    cleared: r.cleared,
  };
  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    const c = r.counts;
    console.log(`gate 债务对账（只读 · 台账 ${displayPath(ledgerAbs)}）：新增 ${c.added} / 增长 ${c.grown} / 缩小 ${c.shrunk} / 清零 ${c.cleared}`);
    console.log(r.unchanged ? '（0/0/0/0 = 与台账一致，无漂移）' : '（有漂移：人工看差异；本工具不写台账 —— 刷新快照走 --report --out）');
    for (const it of [...r.added, ...r.grown].slice(0, 10)) console.log(`  + ${it.severity} ${it.rule} ${it.file} delta=${it.delta}`);
  }
  if (!r.unchanged) process.exit(1);
}

/** --coverage：台账 ↔ 复现判据 manifest 覆盖度（只读）。 */
export function handleCoverage(args, ctx) {
  const { abs, displayPath, BASELINE_PATH } = ctx;
  const ledgerAbs = abs(args.ledger || 'docs/review/gate-debt.json');
  const manifestAbs = abs(args.manifest || 'docs/review/repro/manifest.json');
  if (ledgerAbs === BASELINE_PATH) {
    console.error('[拒绝] --ledger 指向 review-baseline.json：基线不是债务台账');
    process.exit(2);
  }
  const ledger = readJsonOrExit(ledgerAbs, '台账', displayPath);
  const manifest = readJsonOrExit(manifestAbs, 'manifest', displayPath);
  const r = buildDebtCoverage(ledger, manifest);
  if (!r.ok) {
    console.error(`[ERR] 覆盖度算不了（${r.reason}）：ledger=${displayPath(ledgerAbs)} manifest=${displayPath(manifestAbs)}`);
    process.exit(2);
  }
  const result = { ...r.coverage, ledger: displayPath(ledgerAbs), manifest: displayPath(manifestAbs), checkedAt: new Date().toISOString() };
  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    const t = r.coverage.totals;
    console.log(`gate 债务 ↔ 复现判据覆盖度（只读）：blocking ${t.blocking} → covered ${t.covered} / uncovered ${t.uncovered}（ratio ${t.ratio}）；manifest ${t.manifestEntries} 条 / ${t.manifestKeys} 键 / stale ${t.staleManifestKeys}`);
    console.log(`可盖上限（R58-C3 · 差距 4 续）：coverable ${t.coverable}/${t.blocking}（其中 ${t.unsupportedBlocking} 条是项目级综合规则 —— 按设计不生成复现判据，防假候选）；可盖覆盖 ${t.coverableCovered}/${t.coverable} = ${t.coverableRatio}`);
    console.log(`全量口径（R110-C1 · 含非阻断未结回归，不被 blocking=0 时 ratio=1 掩盖）：allItems ${t.allItems} → covered ${t.allCovered} / uncovered ${t.allUncovered}（allRatio ${t.allRatio}；项目级单列 ${t.allUnsupported} 后 allCoverableRatio ${t.allCoverableRatio}）`);
    for (const u of r.coverage.nonBlockingUncovered.slice(0, 10)) console.log(`  [非阻断未覆盖]${u.unsupportedRule ? '（项目级·按设计不生成）' : ''} ${u.severity} ${u.rule} ${u.file}（now ${u.now}）`);
    for (const u of r.coverage.uncovered.slice(0, 10)) console.log(`  [未覆盖]${u.unsupportedRule ? '（项目级·按设计不生成）' : ''} ${u.severity} ${u.rule} ${u.file}（now ${u.now}）`);
    console.log('（覆盖 = manifest 有同 rule+file 的 spec；行级不要求 —— 仍红 / 漂移看 review:repro:verify）');
  }
}

/** --history：读历史快照目录 → 序列 + 逐快照差 + 首末趋势（只读，R58-C2）。 */
export function handleHistory(args, ctx) {
  const { abs, displayPath, BASELINE_PATH } = ctx;
  const historyDirAbs = abs(args.historyDir || 'docs/review/gate-debt-history');
  if (historyDirAbs === dirname(BASELINE_PATH)) {
    console.error('[拒绝] --history-dir 指向 scripts/review（review-baseline.json 所在）：基线目录不是历史快照目录');
    process.exit(2);
  }
  if (!existsSync(historyDirAbs)) {
    console.error(`[ERR] 历史目录不存在：${displayPath(historyDirAbs)}（先 --snapshot 落第一份）`);
    process.exit(2);
  }
  const files = readdirSync(historyDirAbs).filter((f) => f.endsWith('.json')).sort();
  const snaps = [];
  for (const f of files) {
    try {
      snaps.push(JSON.parse(readFileSync(resolve(historyDirAbs, f), 'utf8')));
    } catch (err) {
      console.error(`[ERR] 历史快照坏 JSON：${f}（${err instanceof Error ? err.message : String(err)}）`);
      process.exit(2);
    }
  }
  const r = buildDebtHistory(snaps);
  if (!r.ok) {
    console.error(`[ERR] 历史快照不可构趋势（${r.reason}）：${displayPath(historyDirAbs)}`);
    process.exit(2);
  }
  const result = { ...r.history, historyDir: displayPath(historyDirAbs), checkedAt: new Date().toISOString() };
  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`gate 债务历史（只读 · ${displayPath(historyDirAbs)}）：${r.history.count} 份快照`);
    for (const s of r.history.series) {
      const d = s.deltaRegressions === null
        ? ''
        : `  (Δ 回归 ${s.deltaRegressions >= 0 ? '+' : ''}${s.deltaRegressions} / Δ 阻断 ${s.deltaBlocking >= 0 ? '+' : ''}${s.deltaBlocking})`;
      console.log(`  ${s.snapshotAt}  ${s.regressions} 回归 / ${s.blocking} 阻断${d}`);
    }
    if (r.history.trend) {
      const t = r.history.trend;
      console.log(`首末趋势：Δ 回归 ${t.deltaRegressions >= 0 ? '+' : ''}${t.deltaRegressions} / Δ 阻断 ${t.deltaBlocking >= 0 ? '+' : ''}${t.deltaBlocking}`);
    } else console.log('（不足 2 份：无首末趋势）');
    console.log('（只读：不改台账 / 不改基线；新快照走 --snapshot（append-only））');
  }
}

/** --snapshot：追加式历史快照（append-only，同名已存在 → exit 2 拒绝覆写，R58-C2）。 */
export function handleSnapshot(args, ctx) {
  const { abs, displayPath, BASELINE_PATH } = ctx;
  const historyDirAbs = abs(args.historyDir || 'docs/review/gate-debt-history');
  if (historyDirAbs === dirname(BASELINE_PATH)) {
    console.error('[拒绝] --history-dir 指向 scripts/review（review-baseline.json 所在）：基线目录不是历史快照目录');
    process.exit(2);
  }
  if (!args.report) {
    console.error('缺少 --report <本轮 cross-review --gate --json 的报告>（--snapshot 需要本轮读数）');
    process.exit(2);
  }
  const report = readJsonOrExit(abs(args.report), '报告', displayPath);
  const now = typeof report.generatedAt === 'string' && report.generatedAt ? report.generatedAt : undefined;
  const built = buildGateDebt(report, { now });
  if (!built.ok) {
    console.error(`[ERR] 报告里没有 gate 结果（缺 gate.regressions · ${built.reason}）—— 先跑 cross-review.mjs --gate --json <报告>`);
    process.exit(2);
  }
  const file = resolve(historyDirAbs, snapshotFileName(built.debt));
  if (existsSync(file)) {
    console.error(`[拒绝] 同名快照已存在（append-only，不覆写）：${displayPath(file)}`);
    process.exit(2);
  }
  mkdirSync(historyDirAbs, { recursive: true });
  writeFileSync(file, JSON.stringify(built.debt, null, 2) + '\n');
  const t = built.debt.totals;
  console.log(`gate 债务历史快照（append-only）：${t.regressions} 回归 / ${t.blocking} 阻断 → ${displayPath(file)}`);
  console.log('（不改台账 docs/review/gate-debt.json · 不改基线；趋势看 --history）');
}