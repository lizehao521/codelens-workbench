/**
 * R127 破坏夹具：验证「探针根解析锚定脚本位置」这条判据**有判别力**。
 * 变异体：
 *   M1：把 _r124_dogfood.mjs 的 ROOT 行改回 `const ROOT = process.cwd();` → ①② 必红（KILLED）
 *   M2：锚定锚错层（path.resolve(HERE, '..')，指向 docs/ 而非仓库根）→ ②④⑤ 必红（KILLED）
 *   M3：_r126_dogfood.mjs 改回 `process.cwd()` → ③ 必红（KILLED）
 * 每个变异体单独还原，绝不留下被改坏的文件。
 * 用法：node docs/review/_r127_mutation_probe.mjs（cwd=仓库根）
 * 痕迹：docs/review/round127-mutation.txt
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT_ARG = process.argv.find((a) => a.startsWith('--root='));
const ROOT = ROOT_ARG ? path.resolve(ROOT_ARG.slice('--root='.length)) : path.resolve(HERE, '../..');
const P124 = path.join(ROOT, 'docs', 'review', '_r124_dogfood.mjs');
const P126 = path.join(ROOT, 'docs', 'review', '_r126_dogfood.mjs');
const VITEST = path.join(ROOT, 'server', 'node_modules', 'vitest', 'vitest.mjs');
const TEST = 'tests/probe-root-anchor.test.ts';
const JSON_OUT = path.join(ROOT, 'docs', 'review', '_r127_mut.json');

const orig124 = readFileSync(P124, 'utf8');
const orig126 = readFileSync(P126, 'utf8');
const restore = () => {
  writeFileSync(P124, orig124, 'utf8');
  writeFileSync(P126, orig126, 'utf8');
};

const runTest = () => {
  const r = spawnSync(process.execPath, [VITEST, 'run', TEST, '--reporter=json', `--outputFile=${JSON_OUT}`], {
    cwd: path.join(ROOT, 'server'),
    encoding: 'utf8',
    timeout: 600000,
  });
  let failed = [];
  try {
    const j = JSON.parse(readFileSync(JSON_OUT, 'utf8'));
    failed = j.testResults.flatMap((f) => f.assertionResults.filter((a) => a.status === 'failed').map((a) => a.title.slice(0, 1)));
  } catch {}
  return { status: r.status, failed };
};

const lines = [];
const log = (s) => {
  lines.push(s);
};

restore();
const base = runTest();
log(`基线（未变异）: exit=${base.status} failed=[${base.failed.join(',')}] -> ${base.status === 0 ? 'GREEN' : 'RED（基线不绿，读数作废）'}`);

const results = [];
const probe = (name, file, orig, mutate) => {
  restore();
  const mutated = mutate(orig);
  if (mutated === orig) {
    results.push({ name, verdict: 'FIXTURE-ERROR（find 串未命中，未产生变异）' });
    log(`${name}: FIXTURE-ERROR`);
    return;
  }
  writeFileSync(file, mutated, 'utf8');
  const r = runTest();
  restore();
  const verdict = r.status !== 0 ? 'KILLED' : 'SURVIVED';
  results.push({ name, verdict });
  log(`${name}: exit=${r.status} failed=[${r.failed.join(',')}] -> ${verdict}`);
};

const ROOT_LINE = "const ROOT = ROOT_ARG ? path.resolve(ROOT_ARG.slice('--root='.length)) : path.resolve(HERE, '../..');";

probe('M1 _r124 回到裸 process.cwd()', P124, orig124, (s) =>
  s.replace(ROOT_LINE, 'const ROOT = process.cwd(); // M1'),
);
probe('M2 _r124 锚错层（HERE/.. 指向 docs/）', P124, orig124, (s) =>
  s.replace(ROOT_LINE, "const ROOT = path.resolve(HERE, '..'); // M2"),
);
probe('M3 _r126 回到裸 process.cwd()', P126, orig126, (s) =>
  s.replace(ROOT_LINE, 'const ROOT = process.cwd(); // M3'),
);

restore();
const killed = results.filter((r) => r.verdict === 'KILLED').length;
log(`\n破坏夹具：${killed}/${results.length} KILLED；基线 green=${base.status === 0}`);
writeFileSync(path.join(ROOT, 'docs', 'review', 'round127-mutation.txt'), lines.join('\n') + '\n', 'utf8');
