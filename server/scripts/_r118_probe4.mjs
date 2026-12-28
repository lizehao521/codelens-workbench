/**
 * R118 探针 4：defect-registrar.ts 行数在提交链上的演变。
 * 目的：确认「301 行 > 300 且不在棘轮清单」是否为本轮（R117）引入的红。
 * 若 HEAD 时它是 293 行（=301-8，本轮 +8），则本轮引入红成立。
 */
import { execFileSync } from 'node:child_process';

const sh = (args) => execFileSync('git', args, { encoding: 'utf8', cwd: process.cwd() });
const target = 'server/src/services/rsi/defect-registrar.ts';

const revs = sh(['log', '--format=%H %s', '-8', '--', target])
  .split('\n')
  .filter(Boolean)
  .map((l) => l.slice(0, 40) + '|' + l.slice(41));

const out = [];
for (const r of revs) {
  const [hash, subject] = r.split('|');
  const content = sh(['show', `${hash}:${target}`]);
  out.push({ hash: hash.slice(0, 7), subject: subject.slice(0, 60), lines: content.split('\n').length });
}
const head = sh(['show', `HEAD:${target}`]);
out.push({ hash: 'HEAD', subject: '(working tree HEAD)', lines: head.split('\n').length });
console.log(JSON.stringify(out, null, 2));
