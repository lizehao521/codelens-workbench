// R108 探针2：跑 docs/review/repro 下全部 .repro.mjs，输出每条的 exit 码（0 green / 1 red / 2 error）
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';

const ROOT = resolve(process.argv[2] || '.');
const DIR = join(ROOT, 'docs', 'review', 'repro');
const files = readdirSync(DIR).filter((f) => f.endsWith('.repro.mjs')).sort();
const tally = { green: 0, red: 0, error: 0 };
for (const f of files) {
  const r = spawnSync(process.execPath, [join(DIR, f)], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 120000,
    env: { ...process.env, CODELENS_REPO_ROOT: ROOT },
  });
  const tag = r.status === 0 ? 'GREEN' : r.status === 1 ? 'RED  ' : 'ERROR';
  if (r.status === 0) tally.green += 1;
  else if (r.status === 1) tally.red += 1;
  else tally.error += 1;
  const first = String(r.status === 0 ? r.stdout : r.stderr).trim().split('\n')[0];
  console.log(`[${tag}] ${f}`);
  console.log('        ' + first.slice(0, 220));
}
console.log('TALLY ' + JSON.stringify(tally));
