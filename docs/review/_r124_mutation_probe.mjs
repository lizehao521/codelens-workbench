/**
 * R124 破坏夹具：验证「根解析尊重 --root=」这条判据**有判别力**。
 *
 * 做法：把实现按变异体改坏 → 跑判据 → 必须红（KILLED）。不红 = 判据是装饰。
 * 每个变异体单独还原，绝不留下被改坏的文件。
 * 注意：文件是 CRLF 行尾，变异用**逐行替换**（含 \r）而不是整串替换。
 *
 * 变异体：
 *   M1：`--root=` 解析被忽略（回到 R120-C2 的原样：纯按脚本位置算根）→ 必须 KILLED
 *   M2：`--root=` 指向不存在目录时**回落**真实根（不拒绝）→ 必须 KILLED
 *   M3：`--root=` 优先级低于 cwd（显式参数被 cwd 盖掉）→ 必须 KILLED
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT_ARG = process.argv.find((a) => a.startsWith('--root='));
const ROOT = ROOT_ARG ? path.resolve(ROOT_ARG.slice('--root='.length)) : path.resolve(HERE, '../..');
const GATE_ROOT = path.join(ROOT, 'scripts', 'lib', 'gate-root.mjs');
const TEST = path.join('tests', 'gate-root-resolve.test.ts');

const origRoot = readFileSync(GATE_ROOT, 'utf8');
const eol = origRoot.includes('\r\n') ? '\r\n' : '\n';

const runTest = () => {
  const r = spawnSync(process.execPath, [path.join('node_modules', 'vitest', 'vitest.mjs'), 'run', TEST], {
    cwd: path.join(ROOT, 'server'),
    encoding: 'utf8',
    timeout: 300000,
  });
  return r.status;
};

const restore = () => writeFileSync(GATE_ROOT, origRoot, 'utf8');

const results = [];
const probe = (name, mutate) => {
  restore();
  writeFileSync(GATE_ROOT, mutate(origRoot), 'utf8');
  const code = runTest();
  restore();
  const verdict = code !== 0 ? 'KILLED' : 'SURVIVED';
  results.push({ name, code, verdict });
  console.log(`${name}: exit=${code} -> ${verdict}`);
};

// 基线：未变异时必须绿（否则变异体读数无意义）
restore();
const baseCode = runTest();
console.log(`基线（未变异）: exit=${baseCode} -> ${baseCode === 0 ? 'GREEN' : 'RED（基线不绿，变异体读数作废）'}`);

const lines = origRoot.split(eol);

/** 逐行变异：返回新的行数组。 */
const mutateLines = (fn) => fn([...lines]).join(eol);

// M1：--root= 被忽略（回到纯按脚本位置算根）
probe('M1 忽略 --root=（回到 R120-C2 原样）', () =>
  mutateLines((ls) => {
    const i = ls.findIndex((l) => l.includes("const explicit = argv.find"));
    if (i >= 0) ls[i] = "  const explicit = undefined; // M1: 忽略 --root=";
    return ls;
  }),
);

// M2：--root= 指向不存在目录时不拒绝（回落真实根）
probe('M2 --root= 不存在时不拒绝（回落真实根）', () =>
  mutateLines((ls) => {
    const i = ls.findIndex((l) => l.includes('if (!existsSync(abs))'));
    if (i >= 0) {
      ls[i] = '    if (false) { // M2: 不校验存在性，指向不存在的目录也放行';
    }
    return ls;
  }),
);

// M3：--root= 优先级低于 cwd（显式参数被 cwd 盖掉）
probe('M3 --root= 优先级低于 cwd', () =>
  mutateLines((ls) => {
    const i = ls.findIndex((l) => l.includes('export function resolveGateRoot'));
    if (i >= 0) {
      ls.splice(
        i + 1,
        0,
        "  if (existsSync(join(process.cwd(), 'scripts'))) { return { root: resolve(process.cwd()), source: 'cwd' }; } // M3",
      );
    }
    return ls;
  }),
);

restore();
const killed = results.filter((r) => r.verdict === 'KILLED').length;
console.log(`\n破坏夹具：${killed}/${results.length} KILLED；基线 green=${baseCode === 0}`);
