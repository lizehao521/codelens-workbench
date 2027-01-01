/**
 * 人工待办复核 CLI（R147-C1 · attribution=human）。
 * 用法：node scripts/manual-todo-review.mjs [--today=YYYY-MM-DD] [--check] [--json] [--dry-run] [--out=<path>]
 * 从五本人工作台账/报告只读派生 docs/review/manual-todo-review.md；writes=[]，不改写历史台账。
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { buildManualTodoReview } from './lib/manual-todo-review.mjs';
import { checkBlockedRegisterText, parseRegister } from './lib/blocked-register.mjs';

const arg = (k, d) => {
  const hit = process.argv.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.slice(k.length + 3) : d;
};
const OUT = arg('out', 'docs/review/manual-todo-review.md');
const readText = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const n = (re, s, i = 1) => {
  const m = re.exec(s);
  return m ? Number(m[i]) : 0;
};

// ── 来源 1：demand-snapshot（代码量 / gaps / H1–H5 门槛） ────────────────────
const snapText = readText('docs/review/demand-snapshot.md');
const snapshot = {
  codeFiles: n(/代码文件 (\d+)/, snapText),
  totalLines: n(/\*\*总行数 (\d+)\*\*/, snapText),
  gapsTotal: n(/gaps 共 (\d+) 条/, snapText),
  gapsOpen: n(/gaps 共 \d+ 条 \/ open (\d+) 条/, snapText),
  stalledDays: n(/open \d+ 条 \/ 停滞 (\d+) 天/, snapText),
  blockedCount: n(/blocked (\d+) 条 \/ deferred/, snapText),
  deferredCount: n(/blocked \d+ 条 \/ deferred (\d+) 条/, snapText),
  gates: snapText.split('\n').filter((l) => /^\| H[1-5] \|/.test(l)).map((l) => {
    const c = l.split('|').slice(1, -1).map((x) => x.trim());
    return { id: c[0], status: c[1], condition: c[2], command: c[3] };
  }).filter((g) => /^H[1-5]$/.test(g.id)),
};

// ── 来源 2：demand-refresh-proposal（9 核销 + 3 草案） ─────────────────────
const retireRows = []; const draftRows = [];
let sec = '';
for (const l of readText('docs/review/demand-refresh-proposal.md').split('\n')) {
  if (/^## ①/.test(l)) sec = 'retire';
  else if (/^## ②/.test(l)) sec = 'draft';
  else if (/^## /.test(l)) sec = 'other';
  if (sec === 'retire') {
    const m = /^\| (GAP-\d+) \| ([^|]+) \| ([^|]+) \| 待人工核销 \|$/.exec(l);
    if (m) retireRows.push({ gap_id: m[1], area: m[2].trim(), evidence: m[3].trim() });
  } else if (sec === 'draft') {
    const m = /^\| ([A-Za-z0-9][A-Za-z0-9_-]*) \| ([^|]+) \| ([^|]+) \| 待人工确认 \|$/.exec(l);
    if (m) draftRows.push({ id: m[1], evidence: m[2].trim(), command: m[3].trim() });
  }
}

// ── 来源 3：h2-capability-refresh（真扫读数 + 核销复核结论） ────────────────
const h2Text = readText('docs/review/h2-capability-refresh.md');
const h2Lines = h2Text.split('\n');
const rowOf = (label) => h2Lines.find((l) => l.startsWith(`| ${label} |`)) || '';
const toolRow = rowOf('工具'); const routeRow = rowOf('路由'); const schedRow = rowOf('调度器');
const cliRow = rowOf('CLI'); const wireRow = rowOf('接线巡检'); const epRow = rowOf('HTTP 端点消费');
const deadRow = rowOf('死导出'); const classRow = rowOf('类方法级零引用'); const clientRow = rowOf('客户端死导出');
const scan = {
  toolFileCount: n(/文件 (\d+)/, toolRow),
  registeredCount: n(/注册 (\d+)/, toolRow),
  unregisteredDefs: n(/未注册 (\d+)/, toolRow),
  routeFileCount: n(/挂载 \d+\/(\d+)/, routeRow),
  mountedCount: n(/挂载 (\d+)\//, routeRow),
  timerFiles: n(/timer 文件 (\d+)/, schedRow),
  cliCount: n(/(\d+) 个/, cliRow),
  referencedCount: n(/引用 (\d+)/, cliRow),
  targetCount: n(/目标 (\d+)/, wireRow),
  testOnly: n(/仅测试 (\d+)/, wireRow),
  zeroRef: n(/零引用 (\d+)/, wireRow),
  endpointCount: n(/(\d+) 端点/, epRow),
  apiReferenced: n(/引用 (\d+)/, epRow),
  unreferenced: n(/未引用 (\d+)/, epRow),
  scannedExports: n(/扫描 (\d+)/, deadRow),
  deadExports: n(/死导出 (\d+)/, deadRow),
  classScannedMethods: n(/方法 (\d+)/, classRow),
  classZeroRef: n(/零引用 (\d+)/, classRow),
  clientScannedExports: n(/扫描 (\d+)/, clientRow),
  clientDeadExports: n(/死导出 (\d+)/, clientRow),
};
const evM = /判据文件存在 (\d+)\/4；定向 vitest (\d+)\/(\d+)/.exec(h2Text) || [];
const evidence = { filesExist: Number(evM[1] || 0), testsPassed: Number(evM[2] || 0), testsTotal: Number(evM[3] || 0) };
const retireVerdicts = {};
for (const l of h2Lines) {
  const m = /^\| (GAP-\d+) \| ([^|]+) \| (.*) \|$/.exec(l);
  if (m) retireVerdicts[m[1]] = { ok: /证据成立/.test(m[3]), evidence: m[3].trim() };
}
const h2 = { scan, evidence, retireVerdicts };

// ── 来源 4：code-debt-snapshot（超 300 行存量清单，取 top 5 用） ─────────────
const debtText = readText('docs/review/code-debt-snapshot.md');
const overFiles = debtText.split('\n')
  .filter((l) => /^\| (server|client|scripts)\//.test(l))
  .map((l) => {
    const c = l.split('|').slice(1, -1).map((x) => x.trim());
    if (!/^(存量封顶|新增越线)/.test(c[3] || '')) return null;
    return { path: c[0], lines: Number(c[1]), ceiling: c[2] === '—' ? null : Number(c[2]), status: c[3] };
  })
  .filter(Boolean);
const debt = {
  overCount: n(/超 300 行文件 \*\*(\d+) 个\*\*/, debtText),
  baselineCount: n(/（存量 baseline (\d+) 条）/, debtText),
  unlistedCount: n(/\*\*(\d+) 个新增越线\*\*/, debtText),
  maxLines: n(/最大单文件 (\d+) 行/, debtText),
  overFiles,
};

// ── 来源 5：blocked-register（BLK-01～08 复核） ─────────────────────────────
const blockedText = readText('docs/review/blocked-register.md');
const blocked = { entries: parseRegister(blockedText), checkResult: checkBlockedRegisterText(blockedText) };

// ── 对照账本：CAPABILITY-LEDGER 最近扫描与历史读数（不改写） ────────────────
// R148-T2：账本约定「历史扫描段保留 + 新扫描段追加在末尾」→ 读数一律取**最后一次**匹配（最新一段）。
const ledgerText = readText('CAPABILITY-LEDGER.md');
const lastM = (re) => {
  const all = [...ledgerText.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`))];
  return all.length ? all[all.length - 1] : [];
};
const scanDate = lastM(/最近扫描：\*\*(\d{4}-\d{2}-\d{2})/)[1] || '';
const routeM = lastM(/路由 (\d+)\/(\d+) 已挂载/);
const toolM = lastM(/工具 (\d+) 注册 \/ (\d+) 个/);
const unregM = lastM(/（未注册 (\d+)）/);
const schedM = lastM(/调度器 `setInterval` (\d+) 文件/);
const cliM = lastM(/CLI (\d+) 个（package\.json \/ workflow 引用 (\d+)）/);
const wireM = lastM(/接线巡检 (\d+) 个非测试源文件[\s\S]{0,60}?仅库内 (\d+)、零引用 (\d+)/);
const epM = lastM(/HTTP 端点消费方 (\d+)\/(\d+) 有 client 引用（未引用 (\d+)/);
const deadM = lastM(/扫描导出 (\d+) 个 → \*\*0 引用死导出 (\d+) 个\*\*/);
const classLast = lastM(/`classMethodWiring` = [^\n]*?(\d+) 方法 → 零引用 \*\*(\d+)\*\*/);
const clientM = lastM(/`clientDeadExports` = `client\/src` \d+ 文件 \/ (\d+) 导出 → 零引用 \*\*(\d+)\*\*/);
const ledger = {
  scanDate,
  readings: {
    registeredCount: Number(toolM[1] || 0), toolFileCount: Number(toolM[2] || 0), unregisteredDefs: Number(unregM[1] || 0),
    mountedCount: Number(routeM[1] || 0), routeFileCount: Number(routeM[2] || 0),
    timerFiles: Number(schedM[1] || 0),
    cliCount: Number(cliM[1] || 0), referencedCount: Number(cliM[2] || 0),
    targetCount: Number(wireM[1] || 0), testOnly: Number(wireM[2] || 0), zeroRef: Number(wireM[3] || 0),
    apiReferenced: Number(epM[1] || 0), endpointCount: Number(epM[2] || 0), unreferenced: Number(epM[3] || 0),
    scannedExports: Number(deadM[1] || 0), deadExports: Number(deadM[2] || 0),
    classScannedMethods: Number(classLast[1] || 0), classZeroRef: Number(classLast[2] || 0),
    clientScannedExports: Number(clientM[1] || 0), clientDeadExports: Number(clientM[2] || 0),
  },
};

// ── top 5 拆分建议（只给边界与影响，不实际重构、不抬 ceiling） ───────────────
const SPLIT_PLANS = {
  'server/src/services/agent/agent-loop.service.ts': {
    parts: [{ from: 823, to: 1043, symbols: 'executeToolRound（私有方法）', newFile: 'server/src/services/agent/agent-loop-tool-round.ts' }],
    importImpact: '主文件 import 1 个新 helper；新模块只 import 类型/工具函数，以显式 context 传入 this.deps/LoopState（禁止反向 import 主文件成环）；约 35 处引用（含 agent-loop-e2e 测试）需回归。',
    risk: '中：新模块 221 行正文（含模块头约 235 行 ≤300）；主文件 1542→1322 行 ≤1543 ceiling；check:file-size 低风险，私态抽取需 characterization 基线。',
    netIncrease: '约 +15～+25 行（模块头/import/export；主文件净减约 220 行）',
  },
  'server/src/services/eval/suites.ts': {
    parts: [
      { from: 250, to: 412, symbols: 'job_queue 套件项', newFile: 'server/src/services/eval/eval-suite-job-queue.ts' },
      { from: 630, to: 915, symbols: 'bank_ledger 套件项', newFile: 'server/src/services/eval/eval-suite-bank-ledger.ts' },
    ],
    importImpact: '纯数据项：新模块仅 import type { EvalSuite } from \'./suites.js\'（type-only 无运行时环）；EVAL_SUITES 按原顺序 spread 聚合，findSuite/allSuites 导出不变。',
    risk: '低：新模块 163 行 / 286 行正文均 ≤300（后者含 import/export 约 292 行，余量紧但合规）；主文件 1038→711 行 ≤1039 ceiling。',
    netIncrease: '约 +10～+16 行（两个模块头与主文件聚合 import）',
  },
  'server/scripts/self-upgrade-loop.ts': {
    parts: [{ from: 144, to: 397, symbols: 'quoteArg / run / fenceArgs / diagnose / ledger / parseFence / readLedger / upgradedSet', newFile: 'server/scripts/lib/self-upgrade-loop.helpers.ts' }],
    importImpact: 'helper 移入新模块：child_process/fs 及 lib/* 依赖随迁；ROOT/LEDGER/TASKS_FILE 等顶层常量改参数传入或抽 config 模块（主脚本顶层有 main() 副作用，禁止反向 import）；保留 loadPriorDiagnosis re-export。',
    risk: '中：新模块 254 行正文（含头约 265 行 ≤300）；主文件 1010→756 行 ≤1011 ceiling；需回归 self-upgrade 相关测试与 CLI 启动。',
    netIncrease: '约 +15～+25 行（import/export 拆分）',
  },
  'server/scripts/task-self-upgrade.ts': {
    parts: [
      { from: 124, to: 356, symbols: 'buildTask / buildCodeCheckTask / buildCodeCheckFixTask', newFile: 'server/scripts/lib/task-builders-codecheck.ts' },
      { from: 357, to: 587, symbols: 'buildCodeCheckColumnTask / buildFsReplaceTask / buildFsReplaceFixTask / buildTestRunScaffoldTask', newFile: 'server/scripts/lib/task-builders-fs.ts' },
    ],
    importImpact: '纯字符串构造器：TARGET 常量以参数传入；main 侧 import 两个 builder，输出文本逐字保持；无 fs/http 依赖迁入。',
    risk: '低：新模块 233 行 / 231 行正文（含头约 240 行 ≤300）；主文件 936→472 行 ≤937 ceiling。',
    netIncrease: '约 +20～+30 行（两模块 import/export 与调用参数）',
  },
  'server/src/services/tx/checkpoint.service.ts': {
    parts: [{ from: 717, to: 913, symbols: 'collectCandidates / isSafeDir / pushDirOrSkip / walk / resolveSafeSource', newFile: 'server/src/services/tx/checkpoint-walk.ts' }],
    importImpact: 'fs/promises、path、Dirent/Stats 与 bump/toPosix/CheckpointPathError/SKIP_DIR_NAMES 等依赖迁入新模块；this.blobRoot 改显式参数；CheckpointService 保留同名委托以零行为变化。',
    risk: '中：新模块 197 行正文（含头约 210 行 ≤300）；主文件 914→717 行 ≤915 ceiling；路径越界/软链判定安全语义须基线对照（checkpoint.service.test.ts 572 行）。',
    netIncrease: '约 +15～+25 行（模块头/import/委托签名）',
  },
};
const boundariesValid = Object.entries(SPLIT_PLANS).every(([p, plan]) => {
  if (!existsSync(p)) return false;
  const lineCount = readFileSync(p, 'utf8').split(/\r?\n/).length;
  return plan.parts.every((x) => x.from >= 1 && x.to >= x.from && x.to <= lineCount);
});

const criteriaExists = {};
for (const r of retireRows) {
  const f = /判据文件\s+(\S+)/.exec(r.evidence)?.[1];
  if (f) criteriaExists[f] = existsSync(f);
}

const check = process.argv.includes('--check');
const existing = check && existsSync(OUT) ? readFileSync(OUT, 'utf8') : null;
const today = arg('today', /today=(\d{4}-\d{2}-\d{2})/.exec(existing || '')?.[1] || new Date().toISOString().slice(0, 10));
const r = buildManualTodoReview({ today, snapshot, proposal: { retireRows, draftRows }, h2, debt, ledger, blocked, criteriaExists, splitPlans: SPLIT_PLANS });

if (check) {
  const ok = existing?.replace(/\r\n/g, '\n') === r.text;
  console.log(ok
    ? `[PASS] 人工待办复核一致：核销候选确认 ${r.retireConfirmed}/${r.retireVerdicts.length} · 草案 ${r.draftVerdicts.length} · top 5 拆分 · H1–H5 不伪造（H4 达标 / H1、H5 UNEXEC / H2、H3 未达）`
    : '[FAIL] 人工待办复核与复算不一致');
  process.exitCode = ok ? 0 : 1;
} else if (process.argv.includes('--json')) {
  console.log(JSON.stringify({
    today, writes: r.writes, driftDays: r.driftDays,
    retire: { total: r.retireVerdicts.length, confirmed: r.retireConfirmed },
    draft: r.draftVerdicts.map((v) => ({ id: v.id, verdict: v.verdict })),
    splits: r.splitSuggestions.map((s) => ({ path: s.path, lines: s.lines, parts: s.parts.map((p) => `${p.from}-${p.to}`) })),
    boundariesValid,
    gates: Object.fromEntries(r.gates.map((g) => [g.id, g.status])),
    blocks: { total: r.blockReviews.length, recoveredOk: r.recoveredOk, recoveredTotal: r.recoveredTotal, checkOk: r.blocksCheckOk },
    refactorApplied: r.refactorApplied,
  }, null, 2));
} else if (!process.argv.includes('--dry-run')) {
  writeFileSync(OUT, r.text, 'utf8');
  console.log(`[OK] 已生成 ${OUT}：核销候选确认 ${r.retireConfirmed}/${r.retireVerdicts.length} · 草案 ${r.draftVerdicts.length} · top 5 拆分 · BLK recovered ${r.recoveredOk}/${r.recoveredTotal}`);
} else {
  console.log(`[dry-run] 核销候选确认 ${r.retireConfirmed}/${r.retireVerdicts.length} · 草案 ${r.draftVerdicts.length} · top 5 拆分 · 未落盘`);
}
