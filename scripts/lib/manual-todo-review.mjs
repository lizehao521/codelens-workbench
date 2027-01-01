/**
 * 人工待办复核纯函数层（R147-C1 · attribution=human）。
 *
 * 只读派生：只把四类人工待办做成可逐条复核、可机械复算的建议，供人确认后再由人落账。
 * 绝不自动改写 gaps.jsonl / CAPABILITY-LEDGER.md / defects.jsonl / blocked-register.md；
 * 只出拆分建议，不实际重构、不抬 scripts/file-size-baseline.json 的 ceiling。
 */

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VERDICT_SET = ['确认', '驳回', '需补证据'];

const clean = (s) => String(s ?? '').trim();
const day = (s) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s) ? Date.parse(s.slice(0, 10)) : NaN);
const cell = (s) => clean(s).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** 同一输入逐字节稳定；返回报告文本 + 结构化结论 + writes=[]。 */
export function buildManualTodoReview(ctx = {}) {
  const today = ctx.today || '';
  const snap = ctx.snapshot || {};
  const proposal = ctx.proposal || {};
  const h2 = ctx.h2 || {};
  const scan = h2.scan || {};
  const evidence = h2.evidence || { filesExist: 0, testsPassed: 0, testsTotal: 0 };
  const debt = ctx.debt || {};
  const ledger = ctx.ledger || {};
  const ledgerReadings = ledger.readings || {};
  const blocked = ctx.blocked || { entries: [], checkResult: { ok: false, total: 0, problems: [] } };
  const criteriaExists = ctx.criteriaExists || {};
  const splitPlans = ctx.splitPlans || {};

  // ── 漂移天数（可复算，不依赖预填） ───────────────────────────────────────
  const d0 = day(ledger.scanDate || '');
  const d1 = day(today);
  const driftDays = Number.isFinite(d0) && Number.isFinite(d1)
    ? Math.max(0, Math.floor((d1 - d0) / 86_400_000))
    : (Number.isFinite(proposal.driftDays) ? proposal.driftDays : null);

  // ── ① R144 九条核销候选逐条复核 ─────────────────────────────────────────
  const allGreen = evidence.filesExist >= 4 && evidence.testsTotal > 0 && evidence.testsPassed === evidence.testsTotal;
  const retireVerdicts = (proposal.retireRows || []).map((r) => {
    const hv = h2.retireVerdicts?.[r.gap_id];
    const file = /判据文件\s+(\S+)/.exec(r.evidence || '')?.[1] || '';
    const exists = file ? (file in criteriaExists ? Boolean(criteriaExists[file]) : true) : false;
    let verdict = '需补证据';
    let detail = '';
    if (!hv) detail = 'h2-capability-refresh 无该条复核读数，需补证据';
    else if (!file) detail = '证据缺判据文件路径，需补证据';
    else if (!exists) detail = `判据文件 ${file} 不存在，需补证据`;
    else if (!hv.ok || !allGreen) detail = `h2 复核证据不足（判据文件存在 ${evidence.filesExist}/4、定向 ${evidence.testsPassed}/${evidence.testsTotal}），需补证据`;
    else {
      verdict = '确认';
      const rel = file.replace(/^server\//, '');
      detail = `判据文件 ${file}（存在）；命令 cd server && node node_modules/vitest/vitest.mjs run ${rel} --reporter=json；读数 定向 vitest ${evidence.testsPassed}/${evidence.testsTotal} 绿（h2 证据成立）`;
    }
    return {
      kind: 'retire', gap_id: r.gap_id, area: r.area, verdict,
      evidence: detail, action: verdict === '确认' ? '待人工确认后核销（不自动写 gaps.jsonl）' : '待人工补证据',
    };
  });

  // ── ② 三条新增草案逐条复核 ─────────────────────────────────────────────
  const blockById = new Map((blocked.entries || []).map((e) => [e.id, e]));
  const draftVerdicts = (proposal.draftRows || []).map((d) => {
    const id = clean(d.id);
    const cmd = clean(d.command) || '`node scripts/check-blocked-register.mjs --check`';
    let verdict = '需补证据';
    let detail = '';
    if (/^BLK-/.test(id)) {
      const e = blockById.get(id);
      const status = e?.fields?.['状态'] || '';
      if (!e) detail = `blocked-register 无 ${id} 条目；复检命令 ${cmd}；读数 缺失 → 需补证据`;
      else if (status === 'recovered') {
        verdict = '驳回';
        detail = `${id} 已 recovered（复检日期 ${e.fields?.['复检日期'] || '缺失'}），不再新开草案；复检命令 ${cmd}`;
      } else if (status === 'blocked') {
        verdict = '确认';
        detail = `blocked-register 现存 ${id}（类型 ${e.fields?.['阻塞类型'] || '未知'}，状态 blocked）；复检命令 ${cmd}；读数 ${blocked.checkResult?.total ?? 0} 条登记 PASS`;
      } else detail = `${id} 状态非法/缺失（${status || '空'}），需补证据；复检命令 ${cmd}`;
    } else if (id === 'LEDGER-DRIFT') {
      if (driftDays === null) detail = 'CAPABILITY-LEDGER 扫描日期不可解析，需补证据';
      else if (driftDays === 0) { verdict = '驳回'; detail = `CAPABILITY-LEDGER 最近扫描 ${ledger.scanDate}，无漂移；复检命令 ${cmd}`; }
      else {
        verdict = '确认';
        detail = `CAPABILITY-LEDGER 最近扫描 ${ledger.scanDate}，距 ${today} 漂移 ${driftDays} 天；复检命令 ${cmd}；读数 漂移 ${driftDays} 天（未跑新扫描，不伪造）`;
      }
    } else detail = '无机械复核规则，需人工补充证据';
    return { kind: 'draft', id, verdict, evidence: detail, action: verdict === '确认' ? '待人工确认（不自动写 gaps.jsonl / CAPABILITY-LEDGER.md）' : '待人工复核' };
  });

  const verdicts = [...retireVerdicts, ...draftVerdicts];
  const countVerdict = (arr, v) => arr.filter((x) => x.verdict === v).length;
  const retireConfirmed = countVerdict(retireVerdicts, '确认');

  // ── ③ 超 300 行存量 top 5 拆分建议（只建议，不重构） ───────────────────
  const top5 = [...(debt.overFiles || [])].sort((a, b) => b.lines - a.lines).slice(0, 5);
  const splitSuggestions = top5.map((o) => {
    const plan = splitPlans[o.path];
    if (!plan) {
      return { ...o, parts: [], boundary: '未登记拆分边界（需人工评估）', importImpact: 'UNEXEC', risk: 'UNEXEC', netIncrease: 'UNEXEC' };
    }
    const parts = (plan.parts || []).map((p) => ({ ...p, lines: p.to - p.from + 1 }));
    const boundary = parts.map((p) => `L${p.from}–L${p.to}（${p.symbols}，${p.lines} 行）→ \`${p.newFile}\``).join('；');
    return { ...o, parts, boundary, importImpact: plan.importImpact, risk: plan.risk, netIncrease: plan.netIncrease };
  });
  const refactorApplied = false;
  const splitsWithinLimit = splitSuggestions.every((s) => s.parts.length > 0 && s.parts.every((p) => p.lines <= 300));

  // ── ④ H1–H5 门槛 + 能力账本真扫对比 ───────────────────────────────────
  const gates = (snap.gates && snap.gates.length ? snap.gates : [
    { id: 'H1', status: 'UNEXEC', condition: '跑通 spec §12 八步命令并落读数', command: '`bash scripts/e2e.sh` + §12 命令序列' },
    { id: 'H2', status: '未达', condition: '`CAPABILITY-LEDGER.md` 重新扫描并核销仅库内/未引用项', command: '`npm run ledger:scan -- --json`' },
    { id: 'H3', status: '未达', condition: '`.self-upgrade/gaps.jsonl` open 项逐条核销或转 deferred', command: '`node scripts/check-demand-necessity.mjs`' },
    { id: 'H4', status: '达标', condition: '轮末 12 片全量 0 failed（已达标，保持）', command: '`node .tmp-r136/runner.cjs shards <tag> 12 3`' },
    { id: 'H5', status: 'UNEXEC', condition: '判据塔覆盖率 ≥95% 可复算读数', command: '覆盖率脚本（待立，当前 UNEXEC）' },
  ]).map((g) => {
    let note;
    if (g.id === 'H1') note = '人工可立即复检（本单未执行：UNEXEC 不伪造）';
    else if (g.id === 'H2') note = `可由人立即刷新账本（当前未达：仅库内 ${scan.testOnly ?? '?'} / 零引用 ${scan.zeroRef ?? '?'} / 未引用端点 ${scan.unreferenced ?? '?'} / 死导出 ${scan.deadExports ?? '?'}+${scan.clientDeadExports ?? '?'}；账本 ${ledger.scanDate || '未知'} 漂移 ${driftDays ?? '?'} 天）`;
    else if (g.id === 'H3') note = `可由人立即确认（核销候选确认 ${retireConfirmed}/9 + 草案 ${draftVerdicts.length} 条待人工落账；当前未达：open ${snap.gapsOpen ?? '?'} / 停滞 ${snap.stalledDays ?? '?'} 天）`;
    else if (g.id === 'H4') note = '保持达标（本单不重跑全量回归，沿用既有读数）';
    else note = '受阻塞：覆盖率脚本待立，当前 UNEXEC（不伪造）';
    return { ...g, note };
  });

  const fmtDelta = (label, oldVal, freshVal) => {
    const o = num(oldVal); const f = num(freshVal);
    if (o === null || f === null) return `${label} 未解析`;
    if (o === f) return null;
    return `${label} ${o} → ${f} (${f > o ? '+' : ''}${f - o})`;
  };
  const diffs = (pairs) => {
    const out = pairs.map(([label, o, f]) => fmtDelta(label, o, f)).filter(Boolean);
    return out.length ? out.join('；') : '一致';
  };
  const o = ledgerReadings; const f = scan;
  const ledgerComparison = [
    { dim: '最近扫描', old: ledger.scanDate || '未知', fresh: today, delta: driftDays !== null ? `漂移 ${driftDays} 天` : '未解析' },
    { dim: '工具', old: `注册 ${o.registeredCount ?? '?'} / 文件 ${o.toolFileCount ?? '?'} / 未注册 ${o.unregisteredDefs ?? '?'}`, fresh: `注册 ${f.registeredCount ?? '?'} / 文件 ${f.toolFileCount ?? '?'} / 未注册 ${f.unregisteredDefs ?? '?'}`, delta: diffs([['注册', o.registeredCount, f.registeredCount], ['文件', o.toolFileCount, f.toolFileCount], ['未注册', o.unregisteredDefs, f.unregisteredDefs]]) },
    { dim: '路由', old: `挂载 ${o.mountedCount ?? '?'}/${o.routeFileCount ?? '?'}`, fresh: `挂载 ${f.mountedCount ?? '?'}/${f.routeFileCount ?? '?'}`, delta: diffs([['挂载', o.mountedCount, f.mountedCount], ['文件', o.routeFileCount, f.routeFileCount]]) },
    { dim: '调度器', old: `timer 文件 ${o.timerFiles ?? '?'}`, fresh: `timer 文件 ${f.timerFiles ?? '?'}`, delta: diffs([['timer', o.timerFiles, f.timerFiles]]) },
    { dim: 'CLI', old: `${o.cliCount ?? '?'} 个 / 引用 ${o.referencedCount ?? '?'}`, fresh: `${f.cliCount ?? '?'} 个 / 引用 ${f.referencedCount ?? '?'}`, delta: diffs([['CLI 数', o.cliCount, f.cliCount], ['引用', o.referencedCount, f.referencedCount]]) },
    { dim: '接线巡检', old: `目标 ${o.targetCount ?? '?'} / 仅测试 ${o.testOnly ?? '?'} / 零引用 ${o.zeroRef ?? '?'}`, fresh: `目标 ${f.targetCount ?? '?'} / 仅测试 ${f.testOnly ?? '?'} / 零引用 ${f.zeroRef ?? '?'}`, delta: diffs([['目标', o.targetCount, f.targetCount], ['仅测试', o.testOnly, f.testOnly], ['零引用', o.zeroRef, f.zeroRef]]) },
    { dim: 'HTTP 端点', old: `引用 ${o.apiReferenced ?? '?'}/${o.endpointCount ?? '?'} / 未引用 ${o.unreferenced ?? '?'}`, fresh: `引用 ${f.apiReferenced ?? '?'}/${f.endpointCount ?? '?'} / 未引用 ${f.unreferenced ?? '?'}`, delta: diffs([['引用', o.apiReferenced, f.apiReferenced], ['总数', o.endpointCount, f.endpointCount], ['未引用', o.unreferenced, f.unreferenced]]) },
    { dim: '死导出', old: `扫描 ${o.scannedExports ?? '?'} / 死导出 ${o.deadExports ?? '?'}`, fresh: `扫描 ${f.scannedExports ?? '?'} / 死导出 ${f.deadExports ?? '?'}`, delta: diffs([['扫描', o.scannedExports, f.scannedExports], ['死导出', o.deadExports, f.deadExports]]) },
    { dim: '类方法级', old: `${o.classScannedMethods ?? '?'} 方法 / 零引用 ${o.classZeroRef ?? '?'}`, fresh: `${f.classScannedMethods ?? '?'} 方法 / 零引用 ${f.classZeroRef ?? '?'}`, delta: diffs([['方法', o.classScannedMethods, f.classScannedMethods], ['零引用', o.classZeroRef, f.classZeroRef]]) },
    { dim: '客户端死导出', old: `${o.clientScannedExports ?? '?'} 导出 / 零引用 ${o.clientDeadExports ?? '?'}`, fresh: `${f.clientScannedExports ?? '?'} 导出 / 零引用 ${f.clientDeadExports ?? '?'}`, delta: diffs([['导出', o.clientScannedExports, f.clientScannedExports], ['死导出', o.clientDeadExports, f.clientDeadExports]]) },
  ];

  // ── ⑤ BLK-01～08 逐条复核 ──────────────────────────────────────────────
  const blockReviews = (blocked.entries || []).map((e) => {
    const fl = e.fields || {};
    const status = clean(fl['状态']);
    const readout = clean(fl['复检读数']);
    const date = clean(fl['复检日期']);
    let ok = true; let conditionState = ''; let note = '';
    if (status === 'recovered') {
      if (!readout || !ISO_DATE_RE.test(date)) { ok = false; conditionState = '悬空：recovered 缺复检读数/日期'; note = '不允许悬空，须补复检读数 + YYYY-MM-DD'; }
      else if (today && date > today) { ok = false; conditionState = `悬空：复检日期 ${date} 晚于口径日 ${today}`; note = '复检日期不能晚于口径日'; }
      else { conditionState = `已满足（复检日期 ${date}，复检读数已记录）`; note = readout; }
    } else if (status === 'blocked') {
      if (readout || date) { ok = false; conditionState = '违规：blocked 预填复检结果'; note = '未恢复不得预填复检读数/日期'; }
      else {
        const due = /(\d{4}-\d{2}-\d{2})/.exec(e.title || '')?.[1] || /(\d{4}-\d{2}-\d{2})/.exec(fl['恢复条件'] || '')?.[1] || '';
        if (due && today && today >= due) conditionState = `已到期（${due}），需当日复核`;
        else if (due && today) {
          const remain = Math.max(0, Math.ceil((day(due) - day(today)) / 86_400_000));
          conditionState = `维持 blocked（恢复条件未变）；未到期（${due}，还剩 ${remain} 天）`;
        } else conditionState = '维持 blocked（恢复条件未变）';
      }
    } else { ok = false; conditionState = `状态非法（${status || '空'}）`; }
    return { id: e.id, title: e.title || '', type: fl['阻塞类型'] || '', status, ok, condition: fl['恢复条件'] || '', command: fl['复检命令'] || '', conditionState, readout, date, note };
  });
  const blocksCheckOk = Boolean(blocked.checkResult?.ok);
  const blockedEntries = blockReviews.filter((b) => b.status === 'blocked');
  const recoveredEntries = blockReviews.filter((b) => b.status === 'recovered');
  const recoveredOk = recoveredEntries.filter((b) => b.ok).length;

  // ── 报告文本（同输入逐字节一致） ────────────────────────────────────────
  const N = '\n';
  const text = [
    '# 人工待办复核（只读派生 · 待人工确认）',
    '',
    `> 口径日期 today=${today} · 复算命令 \`node scripts/manual-todo-review.mjs --check\` · attribution=human。`,
    '> 只读派生：**不自动改写 `gaps.jsonl`、`CAPABILITY-LEDGER.md`、`defects.jsonl`、`blocked-register.md`**（writes=[]）；',
    '> 所有结论均为待人工确认的建议，未执行项写 UNEXEC，不伪造；只出拆分建议，**不实际重构、不抬 `scripts/file-size-baseline.json` 的 ceiling**。',
    '',
    '## ① 来源账本读数（只读引用，五本账本/报告）',
    '',
    '| 来源 | 真实读数 |',
    '|---|---|',
    `| \`docs/review/demand-snapshot.md\` | 代码文件 ${snap.codeFiles ?? '?'} / ${snap.totalLines ?? '?'} 行；gaps ${snap.gapsTotal ?? '?'}（open ${snap.gapsOpen ?? '?'} / 停滞 ${snap.stalledDays ?? '?'} 天）；blocked ${snap.blockedCount ?? '?'} / deferred ${snap.deferredCount ?? '?'} |`,
    `| \`docs/review/demand-refresh-proposal.md\` | 核销候选 ${retireVerdicts.length} 条 / 新增草案 ${draftVerdicts.length} 条 / 账本漂移 ${driftDays ?? '?'} 天 |`,
    `| \`docs/review/h2-capability-refresh.md\` | 工具 ${scan.registeredCount ?? '?'} 注册 / 路由 ${scan.mountedCount ?? '?'}/${scan.routeFileCount ?? '?'} / 端点 ${scan.endpointCount ?? '?'}（未引用 ${scan.unreferenced ?? '?'}）/ 死导出 ${scan.deadExports ?? '?'}+${scan.clientDeadExports ?? '?'}；定向 vitest ${evidence.testsPassed}/${evidence.testsTotal} |`,
    `| \`docs/review/code-debt-snapshot.md\` | 超 300 行 ${debt.overCount ?? '?'} 个（baseline ${debt.baselineCount ?? '?'} 条）/ 新增越线 ${debt.unlistedCount ?? '?'} / 最大 ${debt.maxLines ?? '?'} 行 |`,
    `| \`docs/review/blocked-register.md\` | ${blockReviews.length} 条（blocked ${blockedEntries.length} / recovered ${recoveredEntries.length}）；\`check-blocked-register --check\` ${blocksCheckOk ? 'PASS' : 'FAIL'} |`,
    '',
    '## ② R144 九条核销候选 + 三条新增草案逐条复核',
    '',
    '### 2.1 核销候选（9 条，逐条给结论与证据定位）',
    '',
    '| gap_id | area | 结论 | 证据定位（判据文件 · 命令 · 读数） | 动作 |',
    '|---|---|---|---|---|',
    ...retireVerdicts.map((v) => `| ${cell(v.gap_id)} | ${cell(v.area)} | ${v.verdict} | ${cell(v.evidence)} | ${cell(v.action)} |`),
    '',
    `汇总：确认 ${countVerdict(retireVerdicts, '确认')} / 驳回 ${countVerdict(retireVerdicts, '驳回')} / 需补证据 ${countVerdict(retireVerdicts, '需补证据')}（共 ${retireVerdicts.length} 条；均待人工确认，不自动写入 gaps.jsonl）。`,
    '',
    '### 2.2 新增草案（3 条，逐条给结论与证据定位）',
    '',
    '| 草案 id | 结论 | 证据定位（判据/账本 · 命令 · 读数） | 动作 |',
    '|---|---|---|---|',
    ...draftVerdicts.map((v) => `| ${cell(v.id)} | ${v.verdict} | ${cell(v.evidence)} | ${cell(v.action)} |`),
    '',
    `汇总：确认 ${countVerdict(draftVerdicts, '确认')} / 驳回 ${countVerdict(draftVerdicts, '驳回')} / 需补证据 ${countVerdict(draftVerdicts, '需补证据')}（共 ${draftVerdicts.length} 条；均待人工确认，不自动落账）。`,
    '',
    '## ③ 超 300 行存量 top 5 拆分建议（只出建议，不实际重构）',
    '',
    `来源：\`docs/review/code-debt-snapshot.md\`（超 300 行 ${debt.overCount ?? '?'} 个 / 新增越线 ${debt.unlistedCount ?? '?'}）；按行数降序取 top 5。`,
    '**本报告不修改任何源码、不抬 ceiling、不重构存量**；是否立项拆分须人工确认，并按重构单纪律另立 characterization 基线。',
    '',
    '| 路径 | 行数 / ceiling | 拟拆分边界（行号区间 → 新文件） | 依赖/导入影响 | check:file-size 风险 | 净增估算 |',
    '|---|---:|---|---|---|---|',
    ...splitSuggestions.map((s) => `| ${cell(s.path)} | ${s.lines} / ${s.ceiling ?? '—'} | ${cell(s.boundary)} | ${cell(s.importImpact)} | ${cell(s.risk)} | ${cell(s.netIncrease)} |`),
    '',
    `复核：top 5 原文行数 ${splitSuggestions.map((s) => s.lines).join(' / ')}；拟拆新模块正文均 ≤300 行 = ${splitsWithinLimit ? '是' : '否'}（含模块头/import 后仍需重跑 \`node scripts/check-file-size.mjs\`）；\`refactorApplied=${refactorApplied}\`。`,
    '',
    '## ④ H1–H5 收敛门槛与能力账本刷新复核',
    '',
    '### 4.1 CAPABILITY-LEDGER 与 H2 真扫对比（不伪造新扫描）',
    '',
    `CAPABILITY-LEDGER 最近扫描 ${ledger.scanDate || '未知'}，距 ${today} 漂移 **${driftDays ?? '未知'} 天**；复检命令 \`npm run ledger:scan -- --json\`（未跑新扫描，不改历史行）。`,
    '',
    `| 维度 | 账本（${cell(ledger.scanDate || '未知')}） | 真扫（${cell(today)}） | 差异 |`,
    '|---|---|---|---|',
    ...ledgerComparison.map((r) => `| ${cell(r.dim)} | ${cell(r.old)} | ${cell(r.fresh)} | ${cell(r.delta)} |`),
    '',
    '### 4.2 H1–H5 门槛（照抄既有读数，不伪造达标）',
    '',
    '| 门 | 当前状态 | 读数/差距 | 复检命令 | 人工可确认 / 阻塞分类 |',
    '|---|---|---|---|---|',
    ...gates.map((g) => `| ${cell(g.id)} | ${cell(g.status)} | ${cell(g.condition)} | ${cell(g.command)} | ${cell(g.note)} |`),
    '',
    '### 4.3 可由人立即确认 vs 受外部条件阻塞',
    '',
    `- **可由人立即确认**：① 核销候选确认 ${retireConfirmed}/${retireVerdicts.length} 条（待人工写入 gaps.jsonl）；② 新增草案 ${draftVerdicts.length} 条（待人工确认）；③ 能力账本刷新（\`npm run ledger:scan -- --json\`，当前漂移 ${driftDays ?? '?'} 天）；④ H1 复检（\`bash scripts/e2e.sh\` + spec §12）；⑤ top 5 拆分是否立项（仅建议）。`,
    `- **受外部条件阻塞**（blocked-register 未恢复，不改写状态）：${blockedEntries.map((b) => `${b.id} ${b.type}`).join(' / ') || '无'}；H5 受内部条件阻塞（覆盖率脚本待立，当前 UNEXEC）。`,
    '',
    '## ⑤ BLK-01～08 恢复条件复核（逐条）',
    '',
    '| 阻塞项 | 类型 | 状态 | 恢复条件是否变化 / 核对 | 复检读数 / 日期 | 复检命令 |',
    '|---|---|---|---|---|---|',
    ...blockReviews.map((b) => `| ${cell(b.id)} | ${cell(b.type)} | ${cell(b.status)} | ${cell(b.conditionState)} | ${b.status === 'recovered' ? cell(`复检日期 ${b.date || '缺失'}：${b.readout || '缺失'}`) : '—（未恢复，不预填）'} | ${cell(b.command)} |`),
    '',
    `汇总：blocked ${blockedEntries.length} 条 / recovered ${recoveredEntries.length} 条；recovered 合规 **${recoveredOk}/${recoveredEntries.length}**（复检读数 + 日期齐备，不悬空）；\`node scripts/check-blocked-register.mjs --check\` ${blocksCheckOk ? 'PASS' : `FAIL（${blocked.checkResult?.problems?.length ?? 0} 处问题）`}。`,
    '',
    '## ⑥ 只读边界与待人工动作',
    '',
    '- `writes=[]`：未改写 `gaps.jsonl`、`CAPABILITY-LEDGER.md`、`defects.jsonl`、`blocked-register.md` 的任何历史行。',
    '- 待人工确认：9 条核销候选与 3 条新增草案落账；CAPABILITY-LEDGER 刷新；top 5 拆分是否立重构单；H1/H5 复检与 H2/H3 核销推进。',
    '- 不声称任何硬门槛新达标：H4 达标（既有），H1/H5 UNEXEC，H2/H3 未达。',
    '',
  ].join(N);

  return {
    text, writes: [], verdicts, retireVerdicts, draftVerdicts, splitSuggestions,
    refactorApplied, splitsWithinLimit, gates, ledgerComparison, driftDays,
    blockReviews, blocksCheckOk, recoveredOk, recoveredTotal: recoveredEntries.length,
    retireConfirmed, verdictSet: VERDICT_SET,
  };
}
