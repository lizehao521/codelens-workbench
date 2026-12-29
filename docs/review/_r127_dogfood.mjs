/**
 * R127 自用验用（留痕 docs/review/round127-dogfood.txt）：
 * 用**真实入口**证明「探针根解析锚定脚本位置」这条回路真的修好了——不是只看单测。
 *
 * 五个入口：
 *   [1] cwd=仓库根跑 `_r124_dogfood.mjs`（常规入口）→ 四条读数自洽
 *   [2] cwd=server 跑 `_r124_dogfood.mjs`（非常规入口，改前 ENOENT 崩溃）→ 四条读数自洽
 *   [3] cwd=server + `--root=仓库根` 跑 `_r124_dogfood.mjs`（覆盖入口）→ 四条读数自洽
 *   [4] cwd=server 跑 `_r126_dogfood.mjs` → 跑完不崩、四条读数自洽
 *   [5] 真实 `scripts/file-size-baseline.json` 逐字节不变（本轮没动真尺子）
 *
 * 说明：探针的整体 `pass=` 会透传真实棘轮闸的既有红（defect-registrar.ts 329 行越线，
 * HEAD 即如此，属基线豁免）。本探针不断言 pass=true，断言**每条读数自洽 + 真实清单不变**。
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const P124 = path.join(ROOT, 'docs', 'review', '_r124_dogfood.mjs');
const P126 = path.join(ROOT, 'docs', 'review', '_r126_dogfood.mjs');
const REAL_BASELINE = path.join(ROOT, 'scripts', 'file-size-baseline.json');
const SERVER = path.join(ROOT, 'server');

const run = (args, cwd) => spawnSync(process.execPath, args, { cwd, encoding: 'utf8', timeout: 300000 });
const out = [];
const log = (s) => {
  out.push(s);
};
const realBefore = readFileSync(REAL_BASELINE, 'utf8');

const check124 = (tag, r) => {
  const lines = (r.stdout ?? '').split('\n');
  const at = (n) => lines.find((l) => l.startsWith(`[${n}]`)) ?? '';
  const ok =
    at(1).includes('真实清单被读=true') &&
    at(2).includes('夹具清单被读=true') &&
    at(3).includes('夹具被下调=true') &&
    at(3).includes('真实清单字节不变=true') &&
    at(4).includes('拒绝回落=true');
  log(`${tag}: exit=${r.status} 四条读数自洽=${ok} stdout非空=${(r.stdout ?? '').length > 0}`);
  return ok;
};

// [1] 常规入口
const r1 = run([P124], ROOT);
const ok1 = check124('[1] cwd=仓库根 _r124', r1);
// [2] 非常规入口（改前 ENOENT 崩溃）
const r2 = run([P124], SERVER);
const ok2 = check124('[2] cwd=server _r124', r2);
// [3] 覆盖入口
const r3 = run([P124, '--root=' + ROOT], SERVER);
const ok3 = check124('[3] cwd=server + --root=仓库根 _r124', r3);

// [4] _r126 在非常规 cwd 下
const r4 = run([P126], SERVER);
const l4 = (r4.stdout ?? '').split('\n');
const at4 = (n) => l4.find((l) => l.startsWith(`[${n}]`)) ?? '';
const ok4 =
  (r4.stdout ?? '').includes('[1] 只读体检:') &&
  at4(1).includes('真实清单被读=true') &&
  at4(2).includes('exit=0') &&
  at4(3).includes('[拒绝]=true') &&
  at4(4).includes('字节不变=true');
log(`[4] cwd=server _r126: exit=${r4.status} 跑完不崩+读数自洽=${ok4}（改前 stdout 为空，ENOENT 崩溃）`);
log(`     ${l4.join(' | ')}`);

// [5] 真实清单字节不变
const realAfter = readFileSync(REAL_BASELINE, 'utf8');
const ok5 = realAfter === realBefore;
log(`[5] 真实 scripts/file-size-baseline.json 字节不变=${ok5}`);

const pass = ok1 && ok2 && ok3 && ok4 && ok5;
log(`\npass=${pass}（本探针断言「读数自洽 + 真实清单不变」，既有闸红 defect-registrar.ts 329 行属基线豁免）`);
writeFileSync(path.join(ROOT, 'docs', 'review', 'round127-dogfood.txt'), out.join('\n') + '\n', 'utf8');
process.exit(pass ? 0 : 1);
