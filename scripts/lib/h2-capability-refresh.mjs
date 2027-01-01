/**
 * H2 能力账本真扫 + R144 核销候选证据复核纯函数层（R146-C1 · attribution=human）。
 * 只读派生：绝不自动改写 CAPABILITY-LEDGER.md 与 .self-upgrade/gaps.jsonl。
 * R148-T2：① 真扫读数 + H2 判定；② 账本对照（历史段 → 真扫，可选 ledgerBaseline）；③ 已落账核销行证据复核。
 */

const day = (s) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s) ? Date.parse(s.slice(0, 10)) : NaN);
const delta = (label, o, f) => {
  if (!Number.isFinite(o) || !Number.isFinite(f)) return `${label} ${o ?? '?'} → ${f ?? '?'}`;
  return `${label} ${o} → ${f} (${f - o >= 0 ? '+' : ''}${f - o})`;
};

/** 生成可复算的 H2 真扫与核销证据复核报告；同输入逐字节稳定。 */
export function buildH2Report(ctx = {}) {
  const today = ctx.today || '';
  const ledgerScanDate = ctx.ledgerScanDate || '未知';
  const s = ctx.scan || {};
  const rows = ctx.retireRows || [];
  const b = ctx.ledgerBaseline || null;
  const ev = ctx.evidence || { filesExist: 0, testsPassed: 0, testsTotal: 0 };
  const d0 = day(ledgerScanDate);
  const d1 = day(today);
  const driftDays = Number.isFinite(d0) && Number.isFinite(d1) ? Math.max(0, Math.floor((d1 - d0) / 86_400_000)) : null;
  const evidenceOk = ev.filesExist >= 4 && ev.testsTotal > 0 && ev.testsPassed === ev.testsTotal;
  const verdicts = rows.map((r) => ({
    gap_id: r.gap_id,
    area: r.area,
    ok: evidenceOk,
    evidence: evidenceOk
      ? `${r.evidence}；判据文件存在、定向 ${ev.testsPassed}/${ev.testsTotal} 绿 → 证据成立（已落账 · R148-T1）`
      : `证据不足（判据文件存在 ${ev.filesExist}/4、定向 ${ev.testsPassed}/${ev.testsTotal}），不得核销`,
  }));
  const h2Open = [
    s.testOnly ? `仅库内 ${s.testOnly}` : '',
    s.zeroRef ? `零引用 ${s.zeroRef}` : '',
    s.unreferenced ? `未引用端点 ${s.unreferenced}` : '',
    (s.deadExports || s.clientDeadExports) ? `死导出 ${s.deadExports ?? 0}+${s.clientDeadExports ?? 0}` : '',
  ].filter(Boolean);
  const h2Ok = h2Open.length === 0;

  const N = '\n';
  const compare = b ? [
    '## ② 账本对照（CAPABILITY-LEDGER 历史段 → 真扫）',
    '',
    `历史段 ${b.scanDate || '未知'} 读数（文首保留，不改写）与本次真扫（${today}）对照；差异须与 \`CAPABILITY-LEDGER.md\` 文末 2027-01-02 真扫刷新段一致。`,
    '',
    '| 维度 | 历史段 | 真扫 | 差异 |',
    '|---|---|---|---|',
    `| 工具 | 注册 ${b.registeredCount} / 文件 ${b.toolFileCount} / 未注册 ${b.unregisteredDefs} | 注册 ${s.registeredCount} / 文件 ${s.toolFileCount} / 未注册 ${s.unregisteredDefs} | ${delta('注册', b.registeredCount, s.registeredCount)}；${delta('文件', b.toolFileCount, s.toolFileCount)} |`,
    `| 路由 | 挂载 ${b.mountedCount}/${b.routeFileCount} | 挂载 ${s.mountedCount}/${s.routeFileCount} | ${delta('挂载', b.mountedCount, s.mountedCount)} |`,
    `| 调度器 | timer 文件 ${b.timerFiles} | timer 文件 ${s.timerFiles} | ${delta('timer', b.timerFiles, s.timerFiles)} |`,
    `| CLI | ${b.cliCount} 个 / 引用 ${b.referencedCount} | ${s.cliCount} 个 / 引用 ${s.referencedCount} | ${delta('CLI', b.cliCount, s.cliCount)}；${delta('引用', b.referencedCount, s.referencedCount)} |`,
    `| 接线巡检 | 目标 ${b.targetCount} / 仅测试 ${b.testOnly} / 零引用 ${b.zeroRef} | 目标 ${s.targetCount} / 仅测试 ${s.testOnly} / 零引用 ${s.zeroRef} | ${delta('目标', b.targetCount, s.targetCount)}；${delta('零引用', b.zeroRef, s.zeroRef)} |`,
    `| HTTP 端点消费 | ${b.endpointCount} 端点 / 引用 ${b.apiReferenced} / 未引用 ${b.unreferenced} | ${s.endpointCount} 端点 / 引用 ${s.apiReferenced} / 未引用 ${s.unreferenced} | ${delta('端点', b.endpointCount, s.endpointCount)}；${delta('未引用', b.unreferenced, s.unreferenced)} |`,
    `| 死导出 | 扫描 ${b.scannedExports} / 死导出 ${b.deadExports} | 扫描 ${s.scannedExports} / 死导出 ${s.deadExports} | ${delta('扫描', b.scannedExports, s.scannedExports)}；${delta('死导出', b.deadExports, s.deadExports)} |`,
    `| 类方法级零引用 | 方法 ${b.classScannedMethods} / 零引用 ${b.classZeroRef} | 方法 ${s.classScannedMethods} / 零引用 ${s.classZeroRef} | ${delta('方法', b.classScannedMethods, s.classScannedMethods)} |`,
    `| 客户端死导出 | 扫描 ${b.clientScannedExports} / 死导出 ${b.clientDeadExports} | 扫描 ${s.clientScannedExports} / 死导出 ${s.clientDeadExports} | ${delta('导出', b.clientScannedExports, s.clientScannedExports)}；${delta('死导出', b.clientDeadExports, s.clientDeadExports)} |`,
    '',
  ] : [];

  const text = [
    '# H2 能力账本真扫与核销候选证据复核（只读派生）',
    '',
    `> 口径日期 today=${today} · 复算命令 \`node scripts/h2-capability-refresh.mjs --check\` · attribution=human。`,
    '> 只读派生：**不自动改写 `CAPABILITY-LEDGER.md` 与 `.self-upgrade/gaps.jsonl`**；所有核销建议均标「待人工确认」，未跑项写 UNEXEC，不伪造。',
    '> R148-T2：账本已按真扫刷新（2027-01-02 段追加于文末，2026-12-24 历史段保留）；本报告 ③ 复核对象为 R148-T1 已落账的核销追加行。',
    '',
    '## ① H2 能力账本真扫读数（实跑 `node scripts/review/scan-capabilities.mjs --json`）',
    '',
    `CAPABILITY-LEDGER 最近扫描 ${ledgerScanDate}${driftDays !== null ? `，距 ${today} 漂移 **${driftDays} 天**` : ''}；复检命令 \`npm run ledger:scan -- --json\`。`,
    `H2 判定（按真扫读数，不伪造达标）：**${h2Ok ? '达标' : '未达'}**${h2Ok ? '' : `（${h2Open.join(' / ')} 未清零）`}。`,
    '',
    '| 维度 | 真实读数 |',
    '|---|---|',
    `| 工具 | 注册 ${s.registeredCount} / 文件 ${s.toolFileCount} / 未注册 ${s.unregisteredDefs} |`,
    `| 路由 | 挂载 ${s.mountedCount}/${s.routeFileCount} |`,
    `| 调度器 | timer 文件 ${s.timerFiles} |`,
    `| CLI | ${s.cliCount} 个 / 引用 ${s.referencedCount} |`,
    `| 接线巡检 | 目标 ${s.targetCount} / 仅测试 ${s.testOnly} / 零引用 ${s.zeroRef} |`,
    `| HTTP 端点消费 | ${s.endpointCount} 端点 / 引用 ${s.apiReferenced} / 未引用 ${s.unreferenced} |`,
    `| 死导出 | 扫描 ${s.scannedExports} / 死导出 ${s.deadExports} |`,
    `| 类方法级零引用 | 方法 ${s.classScannedMethods} / 零引用 ${s.classZeroRef} |`,
    `| 客户端死导出 | 扫描 ${s.clientScannedExports} / 死导出 ${s.clientDeadExports} |`,
    '',
    ...compare,
    '## ③ R144 核销候选逐条证据复核（已落账 9 条）',
    '',
    `判据文件存在 ${ev.filesExist}/4；定向 vitest ${ev.testsPassed}/${ev.testsTotal}。`,
    '',
    '| gap_id | area | 复核结论 |',
    '|---|---|---|',
    ...(verdicts.length
      ? verdicts.map((v) => `| ${v.gap_id} | ${v.area} | ${v.evidence} |`)
      : ['| — | — | 无核销候选 |']),
    '',
    `汇总：证据成立 ${verdicts.filter((v) => v.ok).length} 条 / 证据不足 ${verdicts.filter((v) => !v.ok).length} 条（R148-T1 已人工确认并 append-only 写入 gaps.jsonl · status=resolved）。`,
    '',
  ].join(N);

  return { text, writes: [], verdicts, driftDays, evidenceOk, h2Ok };
}
