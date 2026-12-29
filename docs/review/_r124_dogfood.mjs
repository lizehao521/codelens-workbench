/** R124 自用验用：用**真实入口**证明 `--root=` 被尊重（而不是只看单测）。
 *
 * 四条真实入口：
 *   [1] cwd=仓库根、不传 --root= → 读真实清单（条目数从当前根清单现读，不硬编码），exit 0
 *   [2] cwd=夹具、传 --root=夹具 → 读夹具清单（2 条）
 *   [3] --tighten --reason= --root=夹具 → 写夹具清单；**真实清单字节不变**（核心安全断言）
 *       （R126-C1 / 来源 R125-C2：轮 125 把「--tighten 必须带 --reason=」立成闸门后，
 *        这一行原先的裸调 `--tighten` 会被闸拒绝 → 探针恒红。此处补理由对齐契约。）
 *   [4] --root= 指向不存在的目录 → exit 2 + 拒绝回落真实仓库
 *
 * R127-C4：清单条目数不再写死（旧硬编码 97），改为从当前 ROOT 的清单现读，
 * 结果文件写前确保 docs/review 存在——测试可用 --root=夹具 让探针整体隔离在夹具内。
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT_ARG = process.argv.find((a) => a.startsWith('--root='));
const ROOT = ROOT_ARG ? path.resolve(ROOT_ARG.slice('--root='.length)) : path.resolve(HERE, '../..');
const GATE = path.join(ROOT, 'scripts', 'check-file-size.mjs');
const REAL_BASELINE = path.join(ROOT, 'scripts', 'file-size-baseline.json');
const run = (args, cwd) => spawnSync(process.execPath, [GATE, ...args], { cwd, encoding: 'utf8', timeout: 120000 });

const out = [];
const log = (s) => {
  out.push(s);
  console.log(s);
};

const dir = mkdtempSync(path.join(tmpdir(), 'codelens-r124-dogfood-'));
mkdirSync(path.join(dir, 'scripts'), { recursive: true });
mkdirSync(path.join(dir, 'server', 'src'), { recursive: true });
writeFileSync(path.join(dir, 'server', 'src', 'big.ts'), Array.from({ length: 400 }, (_, i) => `export const v${i} = ${i};`).join('\n') + '\n', 'utf8');
writeFileSync(path.join(dir, 'server', 'src', 'mid.ts'), Array.from({ length: 350 }, (_, i) => `export const m${i} = ${i};`).join('\n') + '\n', 'utf8');
writeFileSync(
  path.join(dir, 'scripts', 'file-size-baseline.json'),
  JSON.stringify(
    {
      limit: 300,
      entries: [
        { file: 'server/src/big.ts', ceiling: 401 },
        { file: 'server/src/mid.ts', ceiling: 400 },
      ],
    },
    null,
    2,
  ) + '\n',
  'utf8',
);

const realBefore = readFileSync(REAL_BASELINE, 'utf8');
const realMarker = `存量豁免 ${JSON.parse(realBefore).entries.length} 件`;

// [1] cwd=仓库根、不传 --root=
const r1 = run([], ROOT);
log(`[1] cwd=仓库根、不传 --root=: exit=${r1.status} 真实清单被读=${r1.stdout.includes(realMarker)}`);

// [2] --root=夹具
const r2 = run(['--root=' + dir], dir);
log(`[2] --root=夹具: exit=${r2.status} 夹具清单被读=${r2.stdout.includes('存量豁免 2 件')} 根来源=${/来源：(\w+)/.exec(r2.stdout)?.[1] ?? '?'}`);

// [3] --tighten --reason= --root=夹具 → 真实清单不变
const r3 = run(['--tighten', '--reason=R126 探针契约对齐：夹具 ceiling 400 → 实测 351', '--root=' + dir], dir);
const realAfter = readFileSync(REAL_BASELINE, 'utf8');
const mid = JSON.parse(readFileSync(path.join(dir, 'scripts', 'file-size-baseline.json'), 'utf8')).entries.find(
  (e) => e.file === 'server/src/mid.ts',
);
log(`[3] --tighten --reason= --root=夹具: exit=${r3.status} 夹具被下调=${mid.ceiling < 400}（ceiling=${mid.ceiling}） 真实清单字节不变=${realAfter === realBefore}`);

// [4] --root= 不存在
const r4 = run(['--root=' + path.join(dir, 'no-such-dir')], dir);
log(`[4] --root=不存在: exit=${r4.status} UNEXEC=${r4.stderr.includes('UNEXEC')} 拒绝回落=${r4.stderr.includes('拒绝回落真实仓库')} 未读真实=${!r4.stdout.includes(realMarker)}`);

const pass =
  r1.status === 0 &&
  r1.stdout.includes(realMarker) &&
  r2.status === 0 &&
  r2.stdout.includes('存量豁免 2 件') &&
  r3.status === 0 &&
  mid.ceiling < 400 &&
  realAfter === realBefore &&
  r4.status === 2 &&
  r4.stderr.includes('拒绝回落真实仓库') &&
  !r4.stdout.includes(realMarker);
log(`\npass=${pass}`);

mkdirSync(path.join(ROOT, 'docs', 'review'), { recursive: true });
writeFileSync(path.join(ROOT, 'docs', 'review', 'round124-dogfood.txt'), `${out.join('\n')}\n`, 'utf8');
rmSync(dir, { recursive: true, force: true });
