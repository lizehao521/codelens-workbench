/**
 * R126 自用验用（留痕 docs/review/round126-dogfood.txt）：
 * 用**真实入口**走一遍「自用探针 ↔ 闸契约」这条回路，证明探针真在闸下跑绿。
 *
 * 四条真实入口：
 *   [1] 只读体检 `node scripts/check-file-size.mjs`（cwd=仓库根）→ exit 0，真实清单被读
 *   [2] `docs/review/_r124_dogfood.mjs` 全跑 → exit 0 + pass=true（[3] 步不再被 [拒绝]）
 *   [3] `--tighten` 缺 `--reason=` → exit 1 + [拒绝]（闸门仍在，别把闸修没了）
 *   [4] 真实 `scripts/file-size-baseline.json` 逐字节不变（本轮没动真尺子）
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// R127-C1（来源 R126-C4）：锚定脚本位置 + 保留 --root= 覆盖；不再依赖 cwd。
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT_ARG = process.argv.find((a) => a.startsWith('--root='));
const ROOT = ROOT_ARG ? path.resolve(ROOT_ARG.slice('--root='.length)) : path.resolve(HERE, '../..');
const GATE = path.join(ROOT, 'scripts', 'check-file-size.mjs');
const PROBE = path.join(ROOT, 'docs', 'review', '_r124_dogfood.mjs');
const REAL_BASELINE = path.join(ROOT, 'scripts', 'file-size-baseline.json');
const run = (args) =>
  spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', timeout: 300000 });

const out = [];
const log = (s) => {
  out.push(s);
  console.log(s);
};

const realBefore = readFileSync(REAL_BASELINE, 'utf8');

// [1] 只读体检
const r1 = run([GATE]);
log(`[1] 只读体检: exit=${r1.status} 真实清单被读=${r1.stdout.includes('存量豁免')}`);

// [2] 自用探针全跑
const r2 = run([PROBE]);
log(
  `[2] _r124_dogfood.mjs: exit=${r2.status} pass=true=${r2.stdout.includes('pass=true')} ` +
    `被拒=${/\[拒绝\]/.test(r2.stdout + r2.stderr)}`,
);

// [3] 闸门仍在：缺 --reason= 必拒
const r3 = run([GATE, '--tighten']);
log(`[3] --tighten 缺 --reason=: exit=${r3.status} [拒绝]=${r3.stderr.includes('[拒绝]')}`);

// [4] 真实清单字节不变
const realAfter = readFileSync(REAL_BASELINE, 'utf8');
log(`[4] 真实 scripts/file-size-baseline.json 字节不变=${realAfter === realBefore}`);

const pass =
  r1.status === 0 &&
  r1.stdout.includes('存量豁免') &&
  r2.status === 0 &&
  r2.stdout.includes('pass=true') &&
  !/\[拒绝\]/.test(r2.stdout + r2.stderr) &&
  r3.status === 1 &&
  r3.stderr.includes('[拒绝]') &&
  realAfter === realBefore;
log(`\npass=${pass}`);

writeFileSync(path.join(ROOT, 'docs/review/round126-dogfood.txt'), `${out.join('\n')}\n`, 'utf8');
process.exit(pass ? 0 : 1);
