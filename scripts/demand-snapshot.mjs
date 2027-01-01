/**
 * 全代码量驱动的需求侧快照（R143-C1 · attribution=human）。
 * 用法：node scripts/demand-snapshot.mjs [--today=YYYY-MM-DD] [--check] [--json]
 * 只读账本与全仓代码量，生成 docs/review/demand-snapshot.md；--check 按报告内口径日期逐字节复算比对。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { demandSnapshot, foldGapRecords } from './lib/demand-necessity.mjs';

const arg = (k, d) => {
  const hit = process.argv.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.slice(k.length + 3) : d;
};
const OUT = arg('out', 'docs/review/demand-snapshot.md');
const CODE_RE = /\.(ts|tsx|js|jsx|mjs|cjs|mts|py|sh|ps1|sql)$/;
const lines = (p) => (existsSync(p) ? readFileSync(p, 'utf8').split('\n') : []);

function measureCodebase() {
  const files = execFileSync('git', ['ls-files', '-z'], { maxBuffer: 50 * 1024 * 1024 }).toString().split('\0').filter(Boolean);
  const code = files.filter((f) => CODE_RE.test(f));
  const byDir = {};
  let totalLines = 0;
  let srcLines = 0;
  let testLines = 0;
  for (const f of code) {
    let n = 0;
    try { n = readFileSync(f, 'utf8').split('\n').length - 1; } catch { /* skip binary */ }
    totalLines += n;
    const d = f.split('/').slice(0, 2).join('/');
    const x = byDir[d] || (byDir[d] = { files: 0, lines: 0 });
    x.files += 1;
    x.lines += n;
    if (/^server\/src\//.test(f)) srcLines += n;
    if (/test|spec/i.test(f)) testLines += n;
  }
  return { tracked: files.length, files: code.length, totalLines, srcLines, testLines, byDir };
}

function loadLedgers(today) {
  const gaps = foldGapRecords(lines('.self-upgrade/gaps.jsonl').filter(Boolean).flatMap((l, i) => {
    try { const j = JSON.parse(l); return [{ id: j.id || `GAP-${String(i + 1).padStart(2, '0')}`, ...j }]; } catch { return []; }
  }));
  const blocked = lines('docs/review/blocked-register.md').filter((l) => /^- 状态: blocked$/.test(l)).length;
  const deferred = lines('docs/review/defects.jsonl').filter(Boolean).flatMap((l) => {
    try { const j = JSON.parse(l); return j.status === 'deferred' ? [j] : []; } catch { return []; }
  });
  const ledgerText = readFileSync('CAPABILITY-LEDGER.md', 'utf8');
  const scanned = /最近扫描：\*\*(\d{4}-\d{2}-\d{2})/.exec(ledgerText)?.[1] || '未知';
  const gates = {};
  for (const l of lines('docs/review/five-round-summary-r136-140.md')) {
    const m = /^\| (H[1-5]) [^|]*\| \*\*(UNEXEC|未达|达标[^*]*)\*\*/.exec(l);
    if (m) gates[m[1]] = m[2].replace(/（.*$/, '').trim();
  }
  const snap = demandSnapshot({ gaps, blocked: Array.from({ length: blocked }, () => ({ status: 'blocked' })), deferred, today, gates });
  const openAreas = gaps.filter((g) => g.status === 'open').reduce((a, g) => (a[g.area] = (a[g.area] || 0) + 1, a), {});
  return { ...snap, scanned, openAreas };
}

export function render(data, today) {
  const top = Object.entries(data.code.byDir).sort((a, b) => b[1].lines - a[1].lines).slice(0, 10);
  const ratio = data.code.srcLines ? (data.code.testLines / data.code.srcLines).toFixed(2) : '—';
  const areas = Object.entries(data.ledger.openAreas).sort((a, b) => b[1] - a[1]);
  const gates = data.ledger.gates;
  const triggers = [
    { gate: 'H1', cond: '跑通 spec §12 八步命令并落读数', cmd: '`bash scripts/e2e.sh` + §12 命令序列' },
    { gate: 'H2', cond: '`CAPABILITY-LEDGER.md` 重新扫描并核销仅库内/未引用项', cmd: '`npm run ledger:scan -- --json`' },
    { gate: 'H3', cond: '`.self-upgrade/gaps.jsonl` open 项逐条核销或转 deferred', cmd: '`node scripts/check-demand-necessity.mjs`' },
    { gate: 'H4', cond: '轮末 12 片全量 0 failed（已达标，保持）', cmd: '`node .tmp-r136/runner.cjs shards <tag> 12 3`' },
    { gate: 'H5', cond: '判据塔覆盖率 ≥95% 可复算读数', cmd: '覆盖率脚本（待立，当前 UNEXEC）' },
  ];
  return [
    '# 需求侧快照（全代码量驱动 · 只读派生）',
    '',
    `> 口径日期 today=${today} · 复算命令 \`node scripts/demand-snapshot.mjs --check\` · attribution=human。`,
    '> 数据源：\`git ls-files\` 全仓代码行统计 + \`.self-upgrade/gaps.jsonl\` + \`docs/review/blocked-register.md\` + \`docs/review/defects.jsonl\` + \`CAPABILITY-LEDGER.md\` + 五轮总账 H1–H5。',
    '',
    '## ① 全仓代码量基线',
    '',
    `代码文件 ${data.code.files}；**总行数 ${data.code.totalLines}**；server/src ${data.code.srcLines} 行；测试 ${data.code.testLines} 行；**测试/源码行数比 ${ratio}**。（只统计代码文件，不统计非代码文件总数，避免文档提交造成派生漂移）`,
    '',
    '| 目录 | 文件 | 行数 |',
    '|---|---:|---:|',
    ...top.map(([d, x]) => `| ${d} | ${x.files} | ${x.lines} |`),
    '',
    '## ② 需求侧账本读数',
    '',
    `gaps 共 ${data.ledger.totalGaps} 条 / open ${data.ledger.openGaps} 条 / 停滞 ${data.ledger.stagnantDays} 天；能力账本最近扫描 ${data.ledger.scanned}；blocked ${data.ledger.blockedCount} 条 / deferred ${data.ledger.deferredCount} 条。`,
    '',
    'open gap 分布：' + (areas.map(([k, v]) => `${k} ${v}`).join(' / ') || '无') + '。',
    '',
    '## ③ 哪里需要 / 哪里不需要（机械读数）',
    '',
    `- **需要**：open gap 集中的 area（${areas.slice(0, 3).map(([k]) => k).join(' / ') || '无'}）且未被 blocked/deferred 拦住的候选，先过 \`node scripts/check-demand-necessity.mjs --candidate=<json>\`，再过 R141-C1 \`check-target-preflight\`。`,
    `- **暂不需要**：已有判据覆盖（测试/源码行数比 ${ratio}，${data.code.files} 个代码文件）、或已入 \`blocked-register\` 未到恢复条件、或已入 \`deferred-queue\` 未到期的候选一律 \`NO_NEED\`，不得重复立项。`,
    '- **需刷新而非立新单**：gaps 停滞与能力账本停更本身是需求侧信号断流，应先按第三刀刷新账本读数，再决定是否立项。',
    '',
    '## ④ H1–H5 门态与收敛触发条件',
    '',
    '| 门 | 当前状态 | 变绿条件 | 复检命令 |',
    '|---|---|---|---|',
    ...triggers.map((t) => `| ${t.gate} | ${gates[t.gate] || 'UNEXEC'} | ${t.cond} | ${t.cmd} |`),
    '',
    '> 硬门槛未全绿 → 不进入 §14.2 软收敛，也不触发停机确认；本快照只给可复算读数，不伪造达标。',
    '',
  ].join('\n');
}

const check = process.argv.includes('--check');
const existing = check && existsSync(OUT) ? readFileSync(OUT, 'utf8') : null;
const today = arg('today', /today=(\d{4}-\d{2}-\d{2})/.exec(existing || '')?.[1] || new Date().toISOString().slice(0, 10));
const data = { code: measureCodebase(), ledger: loadLedgers(today) };
const text = render(data, today);
if (check) {
  const ok = existing?.replace(/\r\n/g, '\n') === text;
  console.log(ok ? `[PASS] 需求侧快照一致：${data.code.files} 文件 / ${data.code.totalLines} 行 · open ${data.ledger.openGaps} · 停滞 ${data.ledger.stagnantDays} 天` : '[FAIL] 需求侧快照与复算不一致');
  process.exitCode = ok ? 0 : 1;
} else {
  writeFileSync(OUT, text, 'utf8');
  if (process.argv.includes('--json')) console.log(JSON.stringify({ files: data.code.files, lines: data.code.totalLines, ...data.ledger }, null, 2));
  else console.log(`[OK] 已生成 ${OUT}：${data.code.files} 文件 / ${data.code.totalLines} 行 · open ${data.ledger.openGaps} · 停滞 ${data.ledger.stagnantDays} 天`);
}
