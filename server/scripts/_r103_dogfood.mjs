import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const logPath = 'docs/review/metrics-log.jsonl';
const orig = fs.readFileSync(logPath, 'utf8');
const runGate = () => spawnSync(process.execPath, ['scripts/check-value.mjs', '--metrics', '--project'], { encoding: 'utf8' });
const checks = [];
const ck = (name, ok, detail) => { checks.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`); };

const r1 = runGate();
ck('1 真仓 --metrics exit 0 且两载体均为「无观测」', r1.status === 0 && r1.stdout.includes('主动自用频次 | 30 天内本人主动打开干活 ≥ 8 次（不含自动巡检 / 自升级） | 无观测') && r1.stdout.includes('manual 登记与项目段 active_use 口径一致'), `exit=${r1.status}`);

try {
  const bad = orig.replace('"value":"无观测"', '"value":"5"');
  fs.writeFileSync(logPath, bad);
  const r2 = runGate();
  ck('2 自用破坏夹具：台账改 value=5 → 真闸 exit 1 + 口径矛盾', r2.status === 1 && r2.stdout.includes('口径矛盾'), `exit=${r2.status}`);
} finally {
  fs.writeFileSync(logPath, orig);
}

const r3 = runGate();
ck('3 恢复后真闸回绿 exit 0', r3.status === 0, `exit=${r3.status}`);

const fails = checks.filter((c) => !c.ok).length;
fs.writeFileSync('docs/review/round103-dogfood.txt', checks.map((c) => `${c.ok ? 'PASS' : 'FAIL'} ${c.name}: ${c.detail}`).join('\n') + '\n');
console.log(`FAIL=${fails}/${checks.length}`);
process.exit(fails ? 1 : 0);
