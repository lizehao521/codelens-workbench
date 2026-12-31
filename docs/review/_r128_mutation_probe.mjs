/**
 * R128 破坏夹具（R128-C3）：验证「docs/review 历史一次性脚本根解析同构契约」判据有判别力。
 * 变异体（每个单独还原，绝不留下被改坏的文件）：
 *   M1：_r127_scan.mjs 的 DIR 回到 process.cwd() → ⑥⑦ 必红（KILLED）
 *   M2：_r127_sum.mjs 的 ROOT 回到 process.cwd() → ⑥⑧ 必红（KILLED）
 *   M3：_r122_dogfood.mjs 的 ROOT 回到裸 'server' 相对路径 → ⑥ 必红（KILLED）
 * 用法：node docs/review/_r128_mutation_probe.mjs（任意 cwd）
 * 痕迹：docs/review/round128-a-mutation.txt
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT_ARG = process.argv.find((a) => a.startsWith('--root='));
const ROOT = ROOT_ARG ? path.resolve(ROOT_ARG.slice('--root='.length)) : path.resolve(HERE, '../..');
const REVIEW = path.join(ROOT, 'docs', 'review');
const VITEST = path.join(ROOT, 'server', 'node_modules', 'vitest', 'vitest.mjs');
const TEST = 'tests/probe-root-anchor.test.ts';
// R132-C4：JSON 输出改到临时目录，仓库根不再落 _r128_mut.json
const TMP_DIR = mkdtempSync(path.join(tmpdir(), 'r128-mut-'));
const JSON_OUT = path.join(TMP_DIR, '_r128_mut.json');

const runTest = () => {
  const r = spawnSync(process.execPath, [VITEST, 'run', TEST, '--reporter=json', `--outputFile=${JSON_OUT}`], {
    cwd: path.join(ROOT, 'server'),
    encoding: 'utf8',
    timeout: 300000,
  });
  let failed = [];
  try {
    const j = JSON.parse(readFileSync(JSON_OUT, 'utf8'));
    failed = j.testResults.flatMap((f) =>
      f.assertionResults.filter((a) => a.status === 'failed').map((a) => a.title.slice(0, 2)),
    );
  } catch {}
  return { status: r.status, failed };
};

const lines = [];
const log = (s) => {
  lines.push(s);
  console.log(s);
};

const probe = (name, file, find, repl) => {
  const abs = path.join(REVIEW, file);
  const orig = readFileSync(abs, 'utf8');
  try {
    if (!orig.includes(find)) {
      log(`${name}: FIXTURE-ERROR（find 串未命中，未产生变异）`);
      return 'FIXTURE-ERROR';
    }
    writeFileSync(abs, orig.replace(find, repl), 'utf8');
    const r = runTest();
    const verdict = r.status !== 0 ? 'KILLED' : 'SURVIVED';
    log(`${name}: exit=${r.status} failed=[${r.failed.join(',')}] -> ${verdict}`);
    return verdict;
  } finally {
    writeFileSync(abs, orig, 'utf8');
  }
};

const base = runTest();
log(`基线（未变异）: exit=${base.status} failed=[${base.failed.join(',')}] -> ${base.status === 0 ? 'GREEN' : 'RED（基线不绿，读数作废）'}`);

const results = [];
results.push(
  probe('M1 _r127_scan DIR 回到 process.cwd()', '_r127_scan.mjs', "const DIR = path.join(ROOT, 'docs', 'review');", "const DIR = path.join(process.cwd(), 'docs', 'review'); // M1"),
);
results.push(
  probe(
    'M2 _r127_sum ROOT 回到 process.cwd()',
    '_r127_sum.mjs',
    "const ROOT = ROOT_ARG ? path.resolve(ROOT_ARG.slice('--root='.length)) : path.resolve(HERE, '../..');",
    'const ROOT = process.cwd(); // M2',
  ),
);
results.push(
  probe(
    'M3 _r122_dogfood ROOT 回到裸相对 "server"',
    '_r122_dogfood.mjs',
    "const ROOT = ROOT_ARG ? path.resolve(ROOT_ARG.slice('--root='.length)) : path.resolve(HERE, '../..');",
    "const ROOT = 'server'; // M3",
  ),
);

const killed = results.filter((v) => v === 'KILLED').length;
log(`\n破坏夹具：${killed}/${results.length} KILLED；基线 green=${base.status === 0}`);
writeFileSync(path.join(REVIEW, 'round128-a-mutation.txt'), lines.join('\n') + '\n', 'utf8');
rmSync(TMP_DIR, { recursive: true, force: true });
// R132-C4：清掉历史遗留在仓库里的 _r128_mut.json（旧版曾写到 REVIEW 目录）
rmSync(JSON_OUT, { force: true });
const legacyMut = path.join(REVIEW, '_r128_mut.json');
if (existsSync(legacyMut)) rmSync(legacyMut, { force: true });
