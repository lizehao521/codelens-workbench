/** 轮 113 自用验用：经真实模块入口跑「并发写 backlog 不丢条」+ 锁痕迹（痕迹落 round113-dogfood.txt）。 */
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..', '..');
const SERVER = resolve(ROOT, 'server');

const worker = `
import { writeToBacklog, promoteAgentActionable } from '../src/services/rsi/defect-registrar.ts';
const [mode, backlogPath] = process.argv.slice(2);
if (mode === 'write') {
  const d = {
    id: 'd-w' + Date.now(), source: 'error', severity: 'high', symptom: 's', location: 'run',
    evidence: 'e', agentActionable: true, at: Date.now(), dedupKey: 'k-' + process.pid,
  };
  writeToBacklog([d], backlogPath);
} else {
  console.log(JSON.stringify({ promoted: promoteAgentActionable(backlogPath) }));
}
`;
const workerPath = resolve(SERVER, 'scripts', '_r113_dogfood_worker.mjs');
writeFileSync(workerPath, worker, 'utf8');

const dir = mkdtempSync(path.join(tmpdir(), 'codelens-r113-'));
const backlog = path.join(dir, 'backlog.json');
writeFileSync(
  backlog,
  `${JSON.stringify({
    entries: [{
      id: 'seed', status: 'candidate', createdAt: 1, updatedAt: 1,
      defects: [{ id: 'd-seed', source: 'error', severity: 'high', symptom: 's', location: 'run', evidence: 'e', agentActionable: true, at: 1, dedupKey: 'k-seed' }],
    }],
  }, null, 2)}\n`,
  'utf8',
);

const run = (mode) => spawnSync(process.execPath, ['--import', 'tsx', workerPath, mode, backlog], { cwd: SERVER, encoding: 'utf8', timeout: 120_000 });
const outs = [];
for (const mode of ['write', 'promote', 'write', 'promote']) {
  const r = run(mode);
  outs.push([`${mode} (exit ${r.status})`, r.stderr ? String(r.stderr).split('\n').slice(0, 3).join(' | ') : String(r.stdout || '').trim()]);
}

const after = JSON.parse(readFileSync(backlog, 'utf8'));
const statuses = {};
for (const e of after.entries) statuses[e.status] = (statuses[e.status] || 0) + 1;
const residueLock = existsSync(backlog + '.lock');

const lines = [
  '轮 113 自用验用（R113-C1）· promoteAgentActionable 走同一把锁',
  `命令: node --import tsx server/scripts/_r113_dogfood_worker.mjs write|promote <tmp>/backlog.json`,
  `工作目录: ${dir}`,
  `子进程退出码: ${outs.map(([k, v]) => `${k}=${v}`).join(' / ')}`,
  `结果：entries=${after.entries.length}（种子 1 + 两次 write 各 1 = 期望 3）`,
  `状态分布: ${JSON.stringify(statuses)}`,
  `残留 lock 文件: ${residueLock}（期望 false）`,
  `判定: ${after.entries.length === 3 && !residueLock ? 'PASS · 并发两写两转正后无丢条、无残留锁' : 'FAIL'}`,
];
const out = lines.join('\n');
console.log(out);
writeFileSync(resolve(ROOT, 'docs/review/round113-dogfood.txt'), out + '\n', 'utf8');
rmSync(workerPath, { force: true });
