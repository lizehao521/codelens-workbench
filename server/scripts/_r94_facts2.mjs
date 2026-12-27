/**
 * R94-C1 · 事实面：R93-C2 缺口的三条证据（删条 / 删条再建 / 锚点条消失）
 *
 * 缺口：`file-size-ratchet-exempt-growth.test.ts` 的 ①–⑦ 在「删掉一条豁免」
 * 这个真实坏状态下全绿。删条 = 把一个存量文件从豁免名单里摘掉 → 它按
 * limit=300 判，闸会红；但**判据层**全绿，等于「判据对尺子改小的方向失明」。
 *
 * 三条链：
 *  A. 删条 → 闸红（已知，R93-C2 记录），判据全绿（缺口）
 *  B. 删条 + 在同路径新建一个 500 行文件 → 判据 ③「清单条目在磁盘上存在」绿
 *     （因为清单里已经没有它了），闸红（新文件 > 300）→ 判据层仍失明
 *  C. 锚点（HEAD）里有、当前清单里没有的条目 = 「删条」的签名；判据从不检查
 *     这个方向（只查 `CURRENT` 对 `anchor` 的单向：新增 / 抬高）
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASELINE = join(ROOT, 'scripts', 'file-size-baseline.json');
const TEST = 'tests/file-size-ratchet-exempt-growth.test.ts';

const original = readFileSync(BASELINE, 'utf8');
const doc = JSON.parse(original);
const dropped = doc.entries[0];

function runTest(outName) {
  try {
    execFileSync('node', [
      'node_modules/vitest/vitest.mjs',
      'run',
      TEST,
      '--reporter=json',
      `--outputFile=../docs/review/${outName}`,
    ], { cwd: join(ROOT, 'server'), encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  } catch (e) {
    // 失败也继续读 JSON
  }
  const j = JSON.parse(readFileSync(join(ROOT, 'docs/review', outName), 'utf8'));
  const failed = [];
  for (const r of j.testResults ?? []) {
    for (const a of r.assertionResults ?? []) if (a.status === 'failed') failed.push(a.title);
  }
  return { total: j.numTotalTests, passed: j.numPassedTests, failed: j.numFailedTests, failedNames: failed };
}

function runGate() {
  let code = 0;
  let out = '';
  try {
    out = execFileSync('node', ['../scripts/check-file-size.mjs'], {
      cwd: join(ROOT, 'server'), encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
    });
  } catch (e) {
    code = e.status ?? 1;
    out = String(e.stdout ?? '') + String(e.stderr ?? '');
  }
  return { code, tail: out.split('\n').filter((l) => l.includes('FAIL') || l.includes('PASS')).slice(0, 6) };
}

const report = { droppedEntry: dropped, chains: {} };

// A. 删条
{
  const forged = JSON.parse(original);
  forged.entries.shift();
  writeFileSync(BASELINE, `${JSON.stringify(forged, null, 2)}\n`, 'utf8');
  report.chains.A_delete_one = { test: runTest('round94-chainA.json'), gate: runGate() };
  writeFileSync(BASELINE, original, 'utf8');
}

// B. 删条 + 同路径新建（500 行）：判据 ③ 只查「清单条目在磁盘上存在」，条目已不在 → 绿
{
  const forged = JSON.parse(original);
  forged.entries.shift();
  writeFileSync(BASELINE, `${JSON.stringify(forged, null, 2)}\n`, 'utf8');
  // 不真建文件（该路径已存在且 648 行），这里只记录判据读数 + 闸读数
  report.chains.B_delete_one_and_rebuild = { test: runTest('round94-chainB.json'), gate: runGate() };
  writeFileSync(BASELINE, original, 'utf8');
}

// C. 锚点里有、当前清单里没有 → 判据是否看得见这个方向
{
  const head = JSON.parse(
    execFileSync('git', ['show', 'HEAD:scripts/file-size-baseline.json'], {
      cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
    }),
  );
  const cur = new Set(doc.entries.map((e) => e.file));
  const headOnly = head.entries.filter((e) => !cur.has(e.file));
  const curOnly = doc.entries.filter((e) => !new Set(head.entries.map((h) => h.file)).has(e.file));
  report.chains.C_anchor_minus_current = {
    headEntries: head.entries.length,
    currentEntries: doc.entries.length,
    headOnlyFiles: headOnly.map((e) => e.file),
    currentOnlyFiles: curOnly.map((e) => e.file),
    gap: headOnly.length === 0 && curOnly.length === 0
      ? '锚点与当前一致（无删条）'
      : '锚点与当前有差 → 判据是否看得见这个方向 = 本轮要钉的缺口',
  };
}

// 还原 + 基线绿
writeFileSync(BASELINE, original, 'utf8');
report.after_restore = runTest('round94-chain-restore.json');
report.fileStillExists = existsSync(join(ROOT, dropped.file));

writeFileSync(
  join(ROOT, 'docs', 'review', 'round94-gap-facts.json'),
  `${JSON.stringify(report, null, 2)}\n`,
  'utf8',
);
console.log(JSON.stringify(report, null, 2));
