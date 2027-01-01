/**
 * H2 能力账本真扫与核销证据复核 CLI（R146-C1 · attribution=human）。
 * 用法：node scripts/h2-capability-refresh.mjs [--today=YYYY-MM-DD] [--check] [--json] [--out=<path>]
 * 真跑 scan-capabilities.mjs --json 与定向 vitest；只读派生报告，不写人所有台账。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { buildH2Report } from './lib/h2-capability-refresh.mjs';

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

const retireRows = readFileSync('docs/review/demand-refresh-proposal.md', 'utf8').split('\n')
  .filter((l) => /^\| GAP-\d+ \| .+ \| .+ \| 待人工核销 \|$/.test(l))
  .map((l) => {
    const c = l.split('|').map((s) => s.trim());
    return { gap_id: c[1], area: c[2], evidence: c[3] };
  });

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

const r = buildH2Report({ today, ledgerScanDate: '2026-12-24', scan, retireRows, evidence: { filesExist, testsPassed, testsTotal } });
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
