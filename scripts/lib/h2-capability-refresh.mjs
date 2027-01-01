/**
 * H2 能力账本真扫 + R144 核销候选证据复核纯函数层（R146-C1 · attribution=human）。
 * 只读派生：绝不自动改写 CAPABILITY-LEDGER.md 与 .self-upgrade/gaps.jsonl。
 */

const day = (s) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s) ? Date.parse(s.slice(0, 10)) : NaN);

/** 生成可复算的 H2 真扫与核销证据复核报告；同输入逐字节稳定。 */
export function buildH2Report(ctx = {}) {
  const today = ctx.today || '';
  const ledgerScanDate = ctx.ledgerScanDate || '未知';
  const s = ctx.scan || {};
  const rows = ctx.retireRows || [];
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
      ? `${r.evidence}；判据文件存在、定向 ${ev.testsPassed}/${ev.testsTotal} 绿 → 证据成立（待人工确认）`
      : `证据不足（判据文件存在 ${ev.filesExist}/4、定向 ${ev.testsPassed}/${ev.testsTotal}），不得核销`,
  }));

  const N = '\n';
  const text = [
    '# H2 能力账本真扫与核销候选证据复核（只读派生）',
    '',
    `> 口径日期 today=${today} · 复算命令 \`node scripts/h2-capability-refresh.mjs --check\` · attribution=human。`,
    '> 只读派生：**不自动改写 `CAPABILITY-LEDGER.md` 与 `.self-upgrade/gaps.jsonl`**；所有核销建议均标「待人工确认」，未跑项写 UNEXEC，不伪造。',
    '',
    '## ① H2 能力账本真扫读数（实跑 `node scripts/review/scan-capabilities.mjs --json`）',
    '',
    `CAPABILITY-LEDGER 最近扫描 ${ledgerScanDate}${driftDays !== null ? `，距 ${today} 漂移 **${driftDays} 天**` : ''}；复检命令 \`npm run ledger:scan -- --json\`。`,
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
    '## ② R144 核销候选逐条证据复核',
    '',
    `判据文件存在 ${ev.filesExist}/4；定向 vitest ${ev.testsPassed}/${ev.testsTotal}。`,
    '',
    '| gap_id | area | 复核结论 |',
    '|---|---|---|',
    ...(verdicts.length
      ? verdicts.map((v) => `| ${v.gap_id} | ${v.area} | ${v.evidence} |`)
      : ['| — | — | 无核销候选 |']),
    '',
    `汇总：证据成立 ${verdicts.filter((v) => v.ok).length} 条 / 证据不足 ${verdicts.filter((v) => !v.ok).length} 条（待人工确认后写入 gaps.jsonl）。`,
    '',
  ].join(N);

  return { text, writes: [], verdicts, driftDays, evidenceOk };
}
