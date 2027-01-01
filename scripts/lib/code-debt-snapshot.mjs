/**
 * 代码量棘轮与结构债收敛读数纯函数层（R145-C1 · attribution=human）。
 * 只读派生：不修改 scripts/file-size-baseline.json、不抬 ceiling、不重构存量。
 */

/** 生成可复算的结构债快照；同输入逐字节稳定。 */
export function buildCodeDebtSnapshot(input = {}) {
  const today = input.today || '';
  const limit = input.limit || 300;
  const baseline = input.entries || [];
  const baselinePaths = new Set(baseline.map((e) => e.file || e.path));
  const overFiles = [...(input.overFiles || [])].sort((a, b) => b.lines - a.lines);
  const dirStats = [...(input.dirStats || [])].sort((a, b) => b.lines - a.lines);
  const totalFiles = input.totalFiles || 0;
  const totalLines = input.totalLines || 0;
  const srcLines = input.srcLines || 0;
  const testLines = input.testLines || 0;
  const unlisted = overFiles.filter((o) => !baselinePaths.has(o.path));
  const maxLines = overFiles.length ? overFiles[0].lines : 0;
  const ratio = srcLines ? (testLines / srcLines).toFixed(2) : '—';
  const N = '\n';

  const text = [
    '# 代码量棘轮与结构债收敛读数（只读派生）',
    '',
    `> 口径日期 today=${today} · 复算命令 \`node scripts/code-debt-snapshot.mjs --check\` · attribution=human。`,
    '> 纪律：本文件只读派生，**不抬 ceiling、不重构存量、不修改 `scripts/file-size-baseline.json`**；棘轮口径「只保证行数不增长，非无文件超限」。',
    '',
    '## ① 全仓代码量对齐（来自 demand-snapshot）',
    '',
    `代码文件 ${totalFiles} / **${totalLines} 行**；server/src ${srcLines} 行；测试 ${testLines} 行；测试/源码行数比 ${ratio}。`,
    '',
    '| 目录 | 文件 | 行数 | 占比 |',
    '|---|---:|---:|---:|',
    ...dirStats.map((d) => `| ${d.dir} | ${d.files} | ${d.lines} | ${totalLines ? (d.lines / totalLines * 100).toFixed(1) : '—'}% |`),
    '',
    '## ② 超 300 行存量清单与棘轮对照',
    '',
    `limit=${limit}；SCAN_ROOTS 内超 ${limit} 行文件 **${overFiles.length} 个**（存量 baseline ${baseline.length} 条）；**${unlisted.length} 个新增越线**；最大单文件 ${maxLines} 行。`,
    '',
    '| 路径 | 行数 | baseline ceiling | 状态 |',
    '|---|---:|---:|---|',
    ...overFiles.map((o) => {
      const c = baseline.find((e) => (e.file || e.path) === o.path)?.ceiling ?? '—';
      return `| ${o.path} | ${o.lines} | ${c} | ${c === '—' ? '新增越线（待处置）' : '存量封顶'} |`;
    }),
    '',
    '## ③ 收敛触发条件（只读复检）',
    '',
    '- 行数棘轮保持：`node scripts/check-file-size.mjs`（0 越线 = 无增长，非「无超 300 行文件」）。',
    '- 结构债压缩：按上表行数降序择项拆分，不抬 `scripts/file-size-baseline.json`；压缩后重跑本脚本 `--check` 与四闸。',
    '- 能力账本刷新（配合需求侧闭环②）：`npm run ledger:scan -- --json`。',
    '- 需求侧缺口核销（配合 R143/R144）：`node scripts/check-demand-necessity.mjs --candidate=<json>`。',
    '',
  ].join(N);

  return {
    text,
    writes: [],
    overCount: overFiles.length,
    unlistedCount: unlisted.length,
    maxLines,
    dirs: dirStats.length,
  };
}
