/**
 * _r106_dogfood.mjs — 轮 106 自用验用（R106-C1）。
 *
 * 验用回路：`repro-test.mjs --verify` 是真入口（根 package.json review:repro:verify）。
 * 本脚本独立复跑 6 条读数，确认「假红清除」不是恒真：
 *   1) --verify exit 1（有 fixed = 读数变化，不自动销账）；
 *   2) --verify --json：stillRed 0 / fixed 5 / error 0 / entries 5；
 *   3) 反向探针：拷 manifest 并把一条 spec 的 line 指向**无据空 catch**？→ 用临时仓库夹具
 *      更直接：拷一份 fixture 文件（无据空 catch）写临时 manifest → 该条仍 still-red
 *      （证明「放行」只对有据生效，红线没被抹平）；
 *   4) 反向探针 2：--verify 的 closure.readyToClose=true 但 fixed 5（口径 = 不自动销账）；
 *   5) 五个 .repro.mjs 单独跑 → 全部 [GREEN]（判据脚本与 --verify 同口径）；
 *   6) `--coverage` 仍只读 exit 0（未动台账口径）。
 *
 * 输出：docs/review/round106-dogfood.txt（由调用方重定向或本脚本自写）。
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const cli = path.join(root, 'scripts', 'review', 'repro-test.mjs');
const debtCli = path.join(root, 'scripts', 'review', 'gate-debt.mjs');
const manifestPath = path.join(root, 'docs', 'review', 'repro', 'manifest.json');

const lines = [];
const check = (ok, name, note) => {
  lines.push(`${ok ? 'PASS' : 'FAIL'} ${name} — ${note}`);
  return ok;
};
let fails = 0;
const run = (args, cwd = root) =>
  spawnSync(process.execPath, args, { cwd, encoding: 'utf8', timeout: 120_000 });

const verify = run([cli, '--verify', '--json']);
const vOut = JSON.parse(verify.stdout);
fails += check(verify.status === 1, '--verify exit 1（有 fixed = 读数变化）', `status=${verify.status}`) ? 0 : 1;
fails += check(vOut.counts.stillRed === 0, 'stillRed 0（假红清除）', `stillRed=${vOut.counts.stillRed}`) ? 0 : 1;
fails += check(
  vOut.counts.fixed === vOut.counts.entries && vOut.counts.entries === 5,
  'fixed === entries === 5',
  `fixed=${vOut.counts.fixed} entries=${vOut.counts.entries} error=${vOut.counts.error}`,
) ? 0 : 1;
fails += check(vOut.closure.readyToClose === true, 'closure.readyToClose=true（不自动销账仍需人工）', `fixed=${vOut.closure.fixed}`) ? 0 : 1;

// 反向探针：无据空 catch 的临时 spec 仍必须 still-red（红线未被抹平）
const dir = mkdtempSync(path.join(tmpdir(), 'r106-dogfood-'));
mkdirSync(path.join(dir, 'src'), { recursive: true });
const bareFile = path.join(dir, 'src', 'bare.ts');
writeFileSync(bareFile, 'export function g(): number {\n  try {\n    return 1;\n  } catch {\n  }\n  return 0;\n}\n');
const mf = path.join(dir, 'manifest.json');
writeFileSync(
  mf,
  JSON.stringify({
    schema: 'codelens-repro-manifest/v1',
    entries: [
      {
        slug: 'probe-bare',
        spec: { schema: 'codelens-repro/v1', rule: 'L2Q-empty-catch', severity: 'P1', file: bareFile, line: 4, symbol: 'g', evidence: 'catch () {}', kind: 'rule-hit' },
      },
    ],
  }),
);
const probe = run([cli, '--verify', '--manifest', mf, '--json']);
const pOut = JSON.parse(probe.stdout);
fails += check(
  probe.status === 0 && pOut.counts.stillRed === 1,
  '反向探针：无据空 catch 仍 still-red（放行只对有据生效）',
  `status=${probe.status} stillRed=${pOut.counts.stillRed}`,
) ? 0 : 1;

// 五个 .repro.mjs 单独跑 → 全部 GREEN（判据脚本与 --verify 同口径）
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
let green = 0;
for (const e of manifest.entries) {
  const r = run([path.join(root, e.file)]);
  if (r.status === 0) green += 1;
}
fails += check(green === manifest.entries.length, '五个 .repro.mjs 单独跑全 GREEN', `${green}/${manifest.entries.length}`) ? 0 : 1;

// --coverage 只读回归
const cov = run([debtCli, '--coverage', '--json']);
const cOut = JSON.parse(cov.stdout);
fails += check(
  cov.status === 0 && cOut.totals.staleManifestKeys === 3,
  '--coverage 仍 exit 0（台账口径未动 · stale 3 仍是 R105-C2 的欠账）',
  `stale=${cOut.totals.staleManifestKeys}`,
) ? 0 : 1;

lines.push(`FAIL=${fails}/${lines.length}`);
const text = lines.join('\n') + '\n';
writeFileSync(path.join(root, 'docs', 'review', 'round106-dogfood.txt'), text);
console.log(text.trim());
process.exit(fails === 0 ? 0 : 1);
