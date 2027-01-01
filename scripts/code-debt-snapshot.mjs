/**
 * 代码量棘轮与结构债收敛读数 CLI（R145-C1 · attribution=human）。
 * 用法：node scripts/code-debt-snapshot.mjs [--today=YYYY-MM-DD] [--check] [--json] [--dry-run] [--out=<path>]
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { buildCodeDebtSnapshot } from './lib/code-debt-snapshot.mjs';

const arg = (k, d) => {
  const hit = process.argv.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.slice(k.length + 3) : d;
};
const OUT = arg('out', 'docs/review/code-debt-snapshot.md');
const CODE_RE = /\.(ts|tsx|js|jsx|mjs|cjs|mts|py|sh|ps1|sql)$/;
const RATCHET_RE = /\.(ts|tsx|js|jsx|mjs|cjs|mts)$/;
const SCAN_ROOTS = ['server/src', 'client/src', 'server/scripts', 'server/tests', 'client/tests', 'scripts'];

const baseline = JSON.parse(readFileSync('scripts/file-size-baseline.json', 'utf8'));
const files = execFileSync('git', ['ls-files', '-z'], { maxBuffer: 50 * 1024 * 1024 }).toString().split('\0').filter(Boolean);
const code = files.filter((f) => CODE_RE.test(f));
const lineCount = (f) => {
  try { return readFileSync(f, 'utf8').split('\n').length - 1; } catch { return 0; }
};

const byDir = {};
let totalLines = 0;
let srcLines = 0;
let testLines = 0;
for (const f of code) {
  const n = lineCount(f);
  totalLines += n;
  const d = f.split('/').slice(0, 2).join('/');
  const x = byDir[d] || (byDir[d] = { dir: d, files: 0, lines: 0 });
  x.files += 1;
  x.lines += n;
  if (/^server\/src\//.test(f)) srcLines += n;
  if (/test|spec/i.test(f)) testLines += n;
}

const overFiles = code
  .filter((f) => RATCHET_RE.test(f) && SCAN_ROOTS.some((r) => f.startsWith(`${r}/`)))
  .map((f) => ({ path: f, lines: lineCount(f) }))
  .filter((o) => o.lines > (baseline.limit || 300));

const dirStats = Object.values(byDir).sort((a, b) => b.lines - a.lines).slice(0, 10);
const check = process.argv.includes('--check');
const existing = check && existsSync(OUT) ? readFileSync(OUT, 'utf8') : null;
const today = arg('today', /today=(\d{4}-\d{2}-\d{2})/.exec(existing || '')?.[1] || new Date().toISOString().slice(0, 10));

const r = buildCodeDebtSnapshot({
  today,
  limit: baseline.limit || 300,
  entries: baseline.entries || [],
  overFiles,
  dirStats,
  totalFiles: code.length,
  totalLines,
  srcLines,
  testLines,
});

if (check) {
  const ok = existing?.replace(/\r\n/g, '\n') === r.text;
  console.log(ok
    ? `[PASS] 结构债收敛读数一致：${r.overCount} 个超 ${baseline.limit} 行 / ${r.unlistedCount} 个新增越线 / ${code.length} 文件 ${totalLines} 行`
    : '[FAIL] 结构债收敛读数与复算不一致');
  process.exitCode = ok ? 0 : 1;
} else if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ today, writes: r.writes, overCount: r.overCount, unlistedCount: r.unlistedCount, maxLines: r.maxLines, files: code.length, totalLines }, null, 2));
} else if (!process.argv.includes('--dry-run')) {
  writeFileSync(OUT, r.text, 'utf8');
  console.log(`[OK] 已生成 ${OUT}：${r.overCount} 个超 ${baseline.limit} 行 / ${r.unlistedCount} 个新增越线`);
} else {
  console.log(`[dry-run] ${r.overCount} 个超 ${baseline.limit} 行 / ${r.unlistedCount} 个新增越线（未落盘）`);
}
