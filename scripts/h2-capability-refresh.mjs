/**
 * H2 能力账本真扫与核销证据复核 CLI（R146-C1 · attribution=human）。
 * 用法：node scripts/h2-capability-refresh.mjs [--today=YYYY-MM-DD] [--check] [--json] [--out=<path>]
 * 真跑 scan-capabilities.mjs --json 与定向 vitest；只读派生报告，不写人所有台账。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { buildH2Report } from './lib/h2-capability-refresh.mjs';
import { foldGapRecords, lastLedgerScanDate } from './lib/demand-necessity.mjs';

const arg = (k, d) => {
  const hit = process.argv.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.slice(k.length + 3) : d;
};
const OUT = arg('out', 'docs/review/h2-capability-refresh.md');
const CRITERIA = [
  'server/tests/policy-empty-spin-gate.test.ts',
  'server/tests/scripts/deferred-queue.test.ts',
  'server/tests/scripts/check-target-preflight.test.ts',
  'server/tests/rsi-reflection-controller.test.ts',
];

const scanRaw = execFileSync(process.execPath, ['scripts/review/scan-capabilities.mjs', '--json'], {
  encoding: 'utf8', maxBuffer: 50 * 1024 * 1024,
});
const j = JSON.parse(scanRaw);
const scan = {
  toolFileCount: j.tools?.toolFileCount ?? 0,
  registeredCount: j.tools?.registeredCount ?? 0,
  unregisteredDefs: j.tools?.unregisteredDefs?.length ?? 0,
  routeFileCount: j.routes?.routeFileCount ?? 0,
  mountedCount: j.routes?.mountedCount ?? 0,
  timerFiles: j.schedulers?.timerFiles?.length ?? 0,
  cliCount: j.cli?.cliCount ?? 0,
  referencedCount: j.cli?.referencedCount ?? 0,
  targetCount: j.wiring?.targetCount ?? 0,
  testOnly: j.wiring?.testOnly?.length ?? 0,
  zeroRef: j.wiring?.zeroRef?.length ?? 0,
  endpointCount: j.apiConsumers?.endpointCount ?? 0,
  apiReferenced: j.apiConsumers?.referencedCount ?? 0,
  unreferenced: j.apiConsumers?.unreferenced?.length ?? 0,
  scannedExports: j.deadExports?.scannedExports ?? 0,
  deadExports: j.deadExports?.dead?.length ?? 0,
  classScannedMethods: j.classMethodWiring?.scannedMethods ?? 0,
  classZeroRef: j.classMethodWiring?.zeroRef?.length ?? 0,
  clientScannedExports: j.clientDeadExports?.scannedExports ?? 0,
  clientDeadExports: j.clientDeadExports?.dead?.length ?? 0,
};

// R148-T2：核销候选已按 R148-T1 人工确认落账 → 复核对象改为 gaps.jsonl 的已核销追加行（带 criterion 的 resolved 行，按 id 折叠取最新）。
const gapRecords = readFileSync('.self-upgrade/gaps.jsonl', 'utf8').split('\n').filter(Boolean).flatMap((l, i) => {
  try { const j = JSON.parse(l); return [{ id: j.id || `GAP-${String(i + 1).padStart(2, '0')}`, ...j }]; } catch { return []; }
});
const retireRows = foldGapRecords(gapRecords)
  .filter((g) => g.status === 'resolved' && typeof g.criterion === 'string' && g.criterion)
  .map((g) => ({ gap_id: g.id, area: g.area, evidence: g.evidence }));

const filesExist = CRITERIA.filter((f) => existsSync(f)).length;
const vtFile = '../.tmp-r136/h2-vitest.json';
const vitestArgs = ['node_modules/vitest/vitest.mjs', 'run', ...CRITERIA.map((f) => f.replace(/^server\//, '')), '--reporter=json', `--outputFile=${vtFile}`];
execFileSync(process.execPath, vitestArgs, { cwd: 'server', encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
const vt = JSON.parse(readFileSync('.tmp-r136/h2-vitest.json', 'utf8'));
const testsTotal = vt.numTotalTests || 0;
const testsPassed = vt.numPassedTests || 0;

const check = process.argv.includes('--check');
const existing = check && existsSync(OUT) ? readFileSync(OUT, 'utf8') : null;
const today = arg('today', /today=(\d{4}-\d{2}-\d{2})/.exec(existing || '')?.[1] || new Date().toISOString().slice(0, 10));

const ledgerText = readFileSync('CAPABILITY-LEDGER.md', 'utf8');
const ledgerScanDate = lastLedgerScanDate(ledgerText) || '未知';
// 历史段（第一次匹配 = 文首 2026-12-24 段，保留不改写）读数 → 报告 ② 账本对照
const first = (re) => re.exec(ledgerText) || [];
const num = (m, i) => Number(m[i] || 0);
const ledgerBaseline = {
  scanDate: first(/最近扫描：\*\*(\d{4}-\d{2}-\d{2})/)[1] || '',
  registeredCount: num(first(/工具 (\d+) 注册 \/ (\d+) 个/), 1),
  toolFileCount: num(first(/工具 (\d+) 注册 \/ (\d+) 个/), 2),
  unregisteredDefs: num(first(/（未注册 (\d+)）/), 1),
  mountedCount: num(first(/路由 (\d+)\/(\d+) 已挂载/), 1),
  routeFileCount: num(first(/路由 (\d+)\/(\d+) 已挂载/), 2),
  timerFiles: num(first(/调度器 `setInterval` (\d+) 文件/), 1),
  cliCount: num(first(/CLI (\d+) 个（package\.json \/ workflow 引用 (\d+)）/), 1),
  referencedCount: num(first(/CLI (\d+) 个（package\.json \/ workflow 引用 (\d+)）/), 2),
  targetCount: num(first(/接线巡检 (\d+) 个非测试源文件[\s\S]{0,60}?仅库内 (\d+)、零引用 (\d+)/), 1),
  testOnly: num(first(/接线巡检 (\d+) 个非测试源文件[\s\S]{0,60}?仅库内 (\d+)、零引用 (\d+)/), 2),
  zeroRef: num(first(/接线巡检 (\d+) 个非测试源文件[\s\S]{0,60}?仅库内 (\d+)、零引用 (\d+)/), 3),
  apiReferenced: num(first(/HTTP 端点消费方 (\d+)\/(\d+) 有 client 引用（未引用 (\d+)/), 1),
  endpointCount: num(first(/HTTP 端点消费方 (\d+)\/(\d+) 有 client 引用（未引用 (\d+)/), 2),
  unreferenced: num(first(/HTTP 端点消费方 (\d+)\/(\d+) 有 client 引用（未引用 (\d+)/), 3),
  scannedExports: num(first(/扫描导出 (\d+) 个 → \*\*0 引用死导出 (\d+) 个\*\*/), 1),
  deadExports: num(first(/扫描导出 (\d+) 个 → \*\*0 引用死导出 (\d+) 个\*\*/), 2),
  classScannedMethods: num(first(/`classMethodWiring` = [^\n]*?(\d+) 方法 → 零引用 \*\*(\d+)\*\*/), 1),
  classZeroRef: num(first(/`classMethodWiring` = [^\n]*?(\d+) 方法 → 零引用 \*\*(\d+)\*\*/), 2),
  clientScannedExports: num(first(/`clientDeadExports` = `client\/src` \d+ 文件 \/ (\d+) 导出 → 零引用 \*\*(\d+)\*\*/), 1),
  clientDeadExports: num(first(/`clientDeadExports` = `client\/src` \d+ 文件 \/ (\d+) 导出 → 零引用 \*\*(\d+)\*\*/), 2),
};
const r = buildH2Report({ today, ledgerScanDate, ledgerBaseline, scan, retireRows, evidence: { filesExist, testsPassed, testsTotal } });
if (check) {
  const ok = existing?.replace(/\r\n/g, '\n') === r.text;
  console.log(ok
    ? `[PASS] H2 真扫与证据复核一致：工具 ${scan.registeredCount} / 路由 ${scan.mountedCount}/${scan.routeFileCount} / 核销成立 ${r.verdicts.filter((v) => v.ok).length} 条`
    : '[FAIL] H2 真扫与证据复核与复算不一致');
  process.exitCode = ok ? 0 : 1;
} else if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ today, writes: r.writes, scan, filesExist, testsPassed, testsTotal, verdicts: r.verdicts.length }, null, 2));
} else if (!process.argv.includes('--dry-run')) {
  writeFileSync(OUT, r.text, 'utf8');
  console.log(`[OK] 已生成 ${OUT}：核销成立 ${r.verdicts.filter((v) => v.ok).length} / ${r.verdicts.length} 条；定向 ${testsPassed}/${testsTotal}`);
} else {
  console.log(`[dry-run] 工具 ${scan.registeredCount} / 路由 ${scan.mountedCount} / 核销 ${r.verdicts.length} 条（未落盘）`);
}
