/**
 * 轮 112 · R112-C1 自用验用：经**真实 CLI 入口**（node scripts/review/gate-debt.mjs --check）
 * 触发四项行为自检（非只跑单测），并把痕迹落到 docs/review/round112-dogfood.txt。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const lines = [];
let fail = 0;
const ok = (cond, msg) => { if (!cond) fail++; lines.push(`${cond ? 'PASS' : 'FAIL'} ${msg}`); };

const ledgerBefore = readFileSync(resolve(ROOT, 'docs/review/gate-debt.json'), 'utf8');
const r = spawnSync(process.execPath, [resolve(ROOT, 'scripts/review/gate-debt.mjs'), '--check'], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
lines.push(`$ node scripts/review/gate-debt.mjs --check  → exit ${r.status}`);
lines.push(`stdout: ${r.stdout.trim()}`);
ok(r.status === 0, '① --check exit 0（真实 CLI 入口）');
for (const m of ['对账自检', '只读对账自检', '历史自检', '快照文件名自检']) ok(r.stdout.includes(m), `② --check 输出含「${m}」`);

// ③ 判别力：经真实 lib 调用注入坏实现（不经过 vitest）
const self = await import(new URL('../../scripts/review/lib/gate-debt-selfcheck.mjs', import.meta.url).href);
const lib = await import(new URL('../../scripts/review/lib/gate-debt.mjs', import.meta.url).href);
const realCompare = lib.compareDebt;
const badGrown = (p, n) => { const x = realCompare(p, n); return x.ok ? { ...x, counts: { ...x.counts, grown: 0 }, grown: [] } : x; };
ok(self.checkCompareSelf(badGrown).length > 0, '③ 坏实现 1：compareDebt 丢 grown → 被打红');
ok(self.checkReconcileSelf(() => ({ ok: true, unchanged: true, counts: { added: 0, grown: 0, shrunk: 0, cleared: 0 }, added: [], grown: [], shrunk: [], cleared: [] })).length > 0, '④ 坏实现 2：reconcileDebt 恒 unchanged → 被打红');
const realHist = lib.buildDebtHistory;
const badHist = (s) => { const x = realHist(s); return x.ok && x.history ? { ...x, history: { ...x.history, trend: { deltaRegressions: 0, deltaBlocking: 0 } } } : x; };
ok(self.checkHistorySelf(badHist).length > 0, '⑤ 坏实现 3：buildDebtHistory 单份快照编造 trend → 被打红');
ok(self.checkSnapshotNameSelf((d) => `${String(d?.snapshotAt || '2026-01-01T00:00:00.000Z')}.json`).length > 0, '⑥ 坏实现 4：snapshotFileName 保留冒号 → 被打红');
ok(self.runGateDebtSelfChecks().length === 0, '⑦ 真实现下四项自检全部 problems=[]');

const ledgerAfter = readFileSync(resolve(ROOT, 'docs/review/gate-debt.json'), 'utf8');
ok(ledgerAfter === ledgerBefore, '⑧ --check 只读：真台账逐字节不变');

lines.push(`FAIL=${fail}`);
writeFileSync(resolve(ROOT, 'docs/review/round112-dogfood.txt'), lines.join('\n') + '\n');
console.log(lines.join('\n'));
process.exit(fail === 0 ? 0 : 1);
