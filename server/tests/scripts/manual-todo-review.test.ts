/**
 * 判据 · 人工待办复核（R147-C1 · attribution=human）。
 *
 * 钉住：只读派生 writes=[]；R144 九条核销 + 三条草案逐条有结论（确认/驳回/需补证据）；
 * 超 300 行存量 top 5 拆分建议带行号边界且不实际重构、不抬 ceiling；
 * H1–H5 不伪造达标；BLK-01～08 逐条复核且 recovered 不悬空；同输入逐字节一致。
 */
import { describe, expect, it } from 'vitest';
import { buildManualTodoReview } from '../../../scripts/lib/manual-todo-review.mjs';

const retireRows = [
  ['GAP-02', 'policy', 'server/tests/policy-empty-spin-gate.test.ts'],
  ['GAP-04', 'iteration', 'server/tests/scripts/deferred-queue.test.ts'],
  ['GAP-05', 'judge', 'server/tests/scripts/check-target-preflight.test.ts'],
  ['GAP-07', 'observability', 'server/tests/rsi-reflection-controller.test.ts'],
  ['GAP-08', 'observability', 'server/tests/rsi-reflection-controller.test.ts'],
  ['GAP-10', 'observability', 'server/tests/rsi-reflection-controller.test.ts'],
  ['GAP-11', 'observability', 'server/tests/rsi-reflection-controller.test.ts'],
  ['GAP-13', 'iteration', 'server/tests/scripts/deferred-queue.test.ts'],
  ['GAP-14', 'iteration', 'server/tests/scripts/deferred-queue.test.ts'],
].map(([gap_id, area, file]) => ({ gap_id, area, evidence: `判据文件 ${file} 覆盖 area=${area}` }));

const scan = {
  toolFileCount: 29, registeredCount: 30, unregisteredDefs: 0,
  routeFileCount: 24, mountedCount: 24, timerFiles: 8,
  cliCount: 120, referencedCount: 46,
  targetCount: 534, testOnly: 5, zeroRef: 1,
  endpointCount: 94, apiReferenced: 74, unreferenced: 20,
  scannedExports: 1364, deadExports: 3,
  classScannedMethods: 129, classZeroRef: 0,
  clientScannedExports: 339, clientDeadExports: 8,
};

const ledgerReadings = {
  toolFileCount: 29, registeredCount: 30, unregisteredDefs: 0,
  routeFileCount: 24, mountedCount: 24, timerFiles: 8,
  cliCount: 74, referencedCount: 27,
  targetCount: 467, testOnly: 5, zeroRef: 0,
  endpointCount: 94, apiReferenced: 74, unreferenced: 20,
  scannedExports: 1173, deadExports: 3,
  classScannedMethods: 129, classZeroRef: 0,
  clientScannedExports: 320, clientDeadExports: 25,
};

const blockEntry = (id, type, status, extra = {}) => ({
  id,
  title: id === 'BLK-03' ? 'N-C4 到期当日复核（最早到期 2027-01-08）' : `${id} 标题`,
  fields: {
    阻塞类型: type,
    关联单号: id,
    '证据（真实读数）': '真实读数',
    恢复条件: '条件恢复后复检',
    复检命令: `node scripts/check-blocked-register.mjs --check`,
    责任方: '本人',
    状态: status,
    ...extra,
  },
});

const entries = [
  blockEntry('BLK-01', 'permission', 'blocked'),
  blockEntry('BLK-02', 'target_missing', 'blocked'),
  blockEntry('BLK-03', 'not_yet_due', 'blocked'),
  blockEntry('BLK-04', 'local_config', 'blocked'),
  blockEntry('BLK-05', 'network', 'blocked'),
  blockEntry('BLK-06', 'external_value', 'blocked'),
  blockEntry('BLK-07', 'target_missing', 'recovered', { 复检读数: 'group/group HTTP 200', 复检日期: '2027-01-01' }),
  blockEntry('BLK-08', 'network', 'recovered', { 复检读数: 'agent 形态探针 HTTP 200 · 5.15s', 复检日期: '2027-01-02' }),
];

const splitPlans = {
  'server/src/services/agent/agent-loop.service.ts': {
    parts: [{ from: 823, to: 1043, symbols: 'executeToolRound', newFile: 'server/src/services/agent/agent-loop-tool-round.ts' }],
    importImpact: '主文件 import 新 helper；私态以 context 显式传入，避免反向 import 成环',
    risk: '中：新模块 221 行 ≤300；主文件 1542→1322 ≤1543',
    netIncrease: '+15～+25 行',
  },
  'server/src/services/eval/suites.ts': {
    parts: [{ from: 250, to: 412, symbols: 'job_queue', newFile: 'server/src/services/eval/eval-suite-job-queue.ts' }],
    importImpact: '仅 import type { EvalSuite }；EVAL_SUITES 顺序保持不变',
    risk: '低：新模块 163 行 ≤300；主文件 1038→875 ≤1039',
    netIncrease: '+6～+10 行',
  },
  'server/scripts/self-upgrade-loop.ts': {
    parts: [{ from: 144, to: 397, symbols: 'quoteArg/run/fenceArgs/diagnose/ledger/parseFence/readLedger/upgradedSet', newFile: 'server/scripts/lib/self-upgrade-loop.helpers.ts' }],
    importImpact: 'helper 用到的 ROOT/LEDGER 等常量改为参数传入，禁止 import 主脚本（顶层 main() 有副作用）',
    risk: '中：新模块 254 行 ≤300；主文件 1010→756 ≤1011',
    netIncrease: '+15～+25 行',
  },
  'server/scripts/task-self-upgrade.ts': {
    parts: [
      { from: 124, to: 356, symbols: 'buildTask/buildCodeCheckTask/buildCodeCheckFixTask', newFile: 'server/scripts/lib/task-builders-codecheck.ts' },
      { from: 357, to: 587, symbols: 'buildCodeCheckColumnTask/buildFsReplaceTask/buildFsReplaceFixTask/buildTestRunScaffoldTask', newFile: 'server/scripts/lib/task-builders-fs.ts' },
    ],
    importImpact: '纯字符串构造器，TARGET 以参数传入；main 侧 import 两个 builder',
    risk: '低：新模块 233 / 231 行均 ≤300；主文件 936→472 ≤937',
    netIncrease: '+20～+30 行',
  },
  'server/src/services/tx/checkpoint.service.ts': {
    parts: [{ from: 717, to: 913, symbols: 'collectCandidates/isSafeDir/pushDirOrSkip/walk/resolveSafeSource', newFile: 'server/src/services/tx/checkpoint-walk.ts' }],
    importImpact: 'fs/path/Dirent/Stats 与 bump/toPosix/CheckpointPathError 迁入新模块；this.blobRoot 改参数传入',
    risk: '中：新模块 197 行 ≤300；主文件 914→717 ≤915；路径越界语义需基线对照',
    netIncrease: '+15～+25 行',
  },
};

const ctx = {
  today: '2027-01-02',
  snapshot: {
    codeFiles: 2063, totalLines: 264835, gapsTotal: 15, gapsOpen: 12, stalledDays: 13,
    blockedCount: 6, deferredCount: 44,
    gates: [
      { id: 'H1', status: 'UNEXEC', condition: '跑通 spec §12 八步命令并落读数', command: '`bash scripts/e2e.sh` + §12 命令序列' },
      { id: 'H2', status: '未达', condition: '`CAPABILITY-LEDGER.md` 重新扫描并核销仅库内/未引用项', command: '`npm run ledger:scan -- --json`' },
      { id: 'H3', status: '未达', condition: '`.self-upgrade/gaps.jsonl` open 项逐条核销或转 deferred', command: '`node scripts/check-demand-necessity.mjs`' },
      { id: 'H4', status: '达标', condition: '轮末 12 片全量 0 failed（已达标，保持）', command: '`node .tmp-r136/runner.cjs shards <tag> 12 3`' },
      { id: 'H5', status: 'UNEXEC', condition: '判据塔覆盖率 ≥95% 可复算读数', command: '覆盖率脚本（待立，当前 UNEXEC）' },
    ],
  },
  proposal: {
    retireRows,
    draftRows: [
      { id: 'BLK-01', evidence: 'blocked-register 已有阻塞 BLK-01（permission）', command: '`node scripts/check-blocked-register.mjs --check`' },
      { id: 'BLK-02', evidence: 'blocked-register 已有阻塞 BLK-02（target_missing）', command: '`node scripts/check-blocked-register.mjs --check`' },
      { id: 'LEDGER-DRIFT', evidence: 'CAPABILITY-LEDGER 最近扫描 2026-12-24，距 2027-01-02 漂移 9 天', command: '`npm run ledger:scan -- --json`' },
    ],
    driftDays: 9,
  },
  h2: {
    scan,
    evidence: { filesExist: 4, testsPassed: 27, testsTotal: 27 },
    retireVerdicts: Object.fromEntries(retireRows.map((r) => [r.gap_id, { ok: true, evidence: '证据成立' }])),
  },
  debt: {
    overCount: 93, baselineCount: 94, unlistedCount: 0, maxLines: 1542,
    overFiles: [
      { path: 'server/src/services/agent/agent-loop.service.ts', lines: 1542, ceiling: 1543, status: '存量封顶' },
      { path: 'server/src/services/eval/suites.ts', lines: 1038, ceiling: 1039, status: '存量封顶' },
      { path: 'server/scripts/self-upgrade-loop.ts', lines: 1010, ceiling: 1011, status: '存量封顶' },
      { path: 'server/scripts/task-self-upgrade.ts', lines: 936, ceiling: 937, status: '存量封顶' },
      { path: 'server/src/services/tx/checkpoint.service.ts', lines: 914, ceiling: 915, status: '存量封顶' },
      { path: 'server/src/services/judge/judge.service.ts', lines: 581, ceiling: 1149, status: '存量封顶' },
    ],
  },
  ledger: { scanDate: '2026-12-24', readings: ledgerReadings },
  blocked: { entries, checkResult: { ok: true, total: 8, problems: [] } },
  criteriaExists: Object.fromEntries(retireRows.map((r) => [r.evidence.split(' ')[1], true])),
  splitPlans,
};

describe('人工待办复核 · 判据先行', () => {
  it('只读派生：writes=[]，不自动改写历史台账，所有结论待人工确认', () => {
    const r = buildManualTodoReview(ctx);
    expect(r.writes).toEqual([]);
    expect(r.refactorApplied).toBe(false);
    expect(r.text).toContain('不自动改写');
    expect(r.text).toContain('待人工确认');
    expect(r.text).toContain('writes=[]');
    expect(r.verdicts.length).toBe(12);
  });

  it('9 条核销候选逐条有结论并带判据文件 + 命令 + 读数；证据不足不得判确认', () => {
    const r = buildManualTodoReview(ctx);
    expect(r.retireVerdicts.length).toBe(9);
    expect(r.retireVerdicts.every((v) => v.verdict === '确认')).toBe(true);
    expect(r.retireVerdicts.every((v) => /\.test\.ts/.test(v.evidence) && /vitest/.test(v.evidence) && /27\/27/.test(v.evidence))).toBe(true);
    expect(r.text).toContain('GAP-14');
    const bad = buildManualTodoReview({ ...ctx, h2: { ...ctx.h2, evidence: { filesExist: 3, testsPassed: 26, testsTotal: 27 } } });
    expect(bad.retireVerdicts.every((v) => v.verdict === '需补证据')).toBe(true);
    expect(bad.text).toContain('需补证据');
  });

  it('3 条新增草案逐条有结论；已恢复判驳回、缺失判需补证据', () => {
    const r = buildManualTodoReview(ctx);
    expect(r.draftVerdicts.length).toBe(3);
    expect(r.draftVerdicts.map((v) => v.verdict)).toEqual(['确认', '确认', '确认']);
    expect(r.draftVerdicts[2].evidence).toContain('npm run ledger:scan -- --json');
    const changedEntries = entries.map((e) => (e.id === 'BLK-01' ? { ...e, fields: { ...e.fields, 状态: 'recovered', 复检日期: '2027-01-01', 复检读数: '已恢复' } } : e)).filter((e) => e.id !== 'BLK-02');
    const d = buildManualTodoReview({ ...ctx, blocked: { ...ctx.blocked, entries: changedEntries } });
    expect(d.draftVerdicts[0].verdict).toBe('驳回');
    expect(d.draftVerdicts[1].verdict).toBe('需补证据');
    expect(d.draftVerdicts.every((v) => ['确认', '驳回', '需补证据'].includes(v.verdict))).toBe(true);
  });

  it('超 300 行存量按行数降序取 top 5，带行号边界，只出建议不实际重构不抬 ceiling', () => {
    const r = buildManualTodoReview(ctx);
    expect(r.splitSuggestions.length).toBe(5);
    expect(r.splitSuggestions.map((s) => s.lines)).toEqual([1542, 1038, 1010, 936, 914]);
    expect(r.splitSuggestions[0].path).toBe('server/src/services/agent/agent-loop.service.ts');
    expect(r.splitSuggestions[0].parts[0]).toMatchObject({ from: 823, to: 1043, newFile: 'server/src/services/agent/agent-loop-tool-round.ts' });
    expect(r.splitSuggestions.every((s) => s.parts.every((p) => p.lines <= 300 && p.from < p.to))).toBe(true);
    expect(r.splitSuggestions.some((s) => s.path.includes('judge.service'))).toBe(false);
    expect(r.text).toContain('L823–L1043');
    expect(r.text).toContain('不实际重构');
    expect(r.text).toContain('不抬 `scripts/file-size-baseline.json`');
    expect(r.refactorApplied).toBe(false);
  });

  it('H1–H5 不伪造达标：H4 达标 / H1、H5 UNEXEC / H2、H3 未达，并区分人工确认与阻塞', () => {
    const r = buildManualTodoReview(ctx);
    expect(Object.fromEntries(r.gates.map((g) => [g.id, g.status]))).toEqual({ H1: 'UNEXEC', H2: '未达', H3: '未达', H4: '达标', H5: 'UNEXEC' });
    expect(r.text).toContain('| H2 | 未达 |');
    expect(r.text).toContain('| H4 | 达标 |');
    expect(r.text).toContain('`bash scripts/e2e.sh`');
    expect(r.text).toContain('`npm run ledger:scan -- --json`');
    expect(r.text).toContain('外部条件阻塞');
    expect(r.driftDays).toBe(9);
    expect(r.text).toContain('74 → 120 (+46)');
  });

  it('BLK-01～08 逐条复核：recovered 不悬空、blocked 不预填；同输入复算逐字节一致', () => {
    const r = buildManualTodoReview(ctx);
    expect(r.blockReviews.length).toBe(8);
    expect(r.blockReviews.filter((b) => b.status === 'recovered').every((b) => b.ok)).toBe(true);
    expect(r.blockReviews.find((b) => b.id === 'BLK-03').conditionState).toContain('未到期');
    expect(r.text).toContain('BLK-08');
    expect(r.text).toContain('复检日期 2027-01-02');
    const dangling = buildManualTodoReview({
      ...ctx,
      blocked: { ...ctx.blocked, entries: entries.map((e) => (e.id === 'BLK-08' ? { ...e, fields: { ...e.fields, 复检读数: '' } } : e)) },
    });
    expect(dangling.blockReviews.find((b) => b.id === 'BLK-08').ok).toBe(false);
    expect(dangling.text).toContain('悬空');
    const prefilled = buildManualTodoReview({
      ...ctx,
      blocked: { ...ctx.blocked, entries: entries.map((e) => (e.id === 'BLK-05' ? { ...e, fields: { ...e.fields, 复检读数: '预填' } } : e)) },
    });
    expect(prefilled.blockReviews.find((b) => b.id === 'BLK-05').ok).toBe(false);
    expect(buildManualTodoReview(ctx).text).toBe(r.text);
  });
});
