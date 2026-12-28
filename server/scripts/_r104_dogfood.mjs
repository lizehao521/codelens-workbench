/**
 * _r104_dogfood.mjs — R101-C3 自用验用：债务台账与本轮真实读数对得上，且闸仍能红。
 * 只读判据 / 临时改台账（自证会红）→ 还原 → 复绿；基线文件逐字节不变。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const LEDGER = 'docs/review/gate-debt.json';
const REPORT = 'docs/review/round104-gate-baseline.json';
const BASE = 'scripts/review/review-baseline.json';
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex').slice(0, 12);

const run = (args) => {
  try {
    const out = execFileSync(process.execPath, args, { encoding: 'utf8' });
    return { code: 0, out: out.trim().split('\n').slice(0, 3).join(' | ') };
  } catch (e) {
    return { code: e.status, out: String(e.stdout || '').trim().split('\n').slice(0, 3).join(' | ') };
  }
};

let fails = 0;
const transcript = [];
const check = (name, ok, detail) => {
  if (!ok) fails += 1;
  const line = `[${ok ? 'OK' : 'FAIL'}] ${name}${detail ? ` — ${detail}` : ''}`;
  transcript.push(line);
  console.log(line);
};

const baseBefore = sha(BASE);
const ledgerBefore = readFileSync(LEDGER, 'utf8');

// ① 真仓：对账 0 漂移
const r1 = run(['scripts/review/gate-debt.mjs', '--reconcile', '--report', REPORT]);
check('① 真仓对账 exit 0（无漂移）', r1.code === 0, `exit=${r1.code} · ${r1.out}`);

// ② 闸本体：--gate 仍 PASS，阻断 0
const r2 = run(['scripts/review/cross-review.mjs', '--gate', '--json', 'docs/review/round104-gate-dogfood.json', '--quiet']);
check('② --gate exit 0（阻断 0）', r2.code === 0, `exit=${r2.code}`);

// ③ 反向探针：删掉台账里 3 条 → 对账必须红（exit 1，不是恒绿）
const tampered = JSON.parse(ledgerBefore);
tampered.items = tampered.items.slice(3);
tampered.totals.regressions = tampered.items.length;
writeFileSync(LEDGER, `${JSON.stringify(tampered, null, 2)}\n`);
const r3 = run(['scripts/review/gate-debt.mjs', '--reconcile', '--report', REPORT]);
check('③ 反向探针：台账缺 3 条 → 对账红 exit 1', r3.code === 1, `exit=${r3.code} · ${r3.out}`);

// ④ 还原 → 复绿
writeFileSync(LEDGER, ledgerBefore);
const r4 = run(['scripts/review/gate-debt.mjs', '--reconcile', '--report', REPORT]);
check('④ 还原后复绿 exit 0', r4.code === 0, `exit=${r4.code}`);

// ⑤ 判决只随证据变：闸门基线未被洗绿
check('⑤ review-baseline.json 逐字节不变', sha(BASE) === baseBefore, `sha=${sha(BASE)}`);
check('⑥ 台账已还原（逐字节）', readFileSync(LEDGER, 'utf8') === ledgerBefore);

const tail = `FAIL=${fails}/6`;
transcript.push(tail);
console.log(tail);
const stamp = new Date().toISOString();
const body = [
  `# 轮 104 · R101-C3 自用验用痕迹（${stamp}）`,
  '',
  '命令：`node server/scripts/_r104_dogfood.mjs`（cwd=仓库根）',
  '',
  '```',
  ...transcript,
  '```',
  '',
  `基线 sha（review-baseline.json）= ${baseBefore}（未变）`,
  `台账 = ${LEDGER}；本轮报告 = ${REPORT}；基线文件 = ${BASE}`,
  '',
].join('\n');
writeFileSync('docs/review/round104-dogfood.txt', body);
process.exit(fails === 0 ? 0 : 1);
