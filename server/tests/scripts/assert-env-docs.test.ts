/**
 * assert-env-docs 接线 + 自证（R9-C2）：修好的闸必须有人按扳机。
 *
 * 诊断（轮 9 · 方向一「以逻辑审质量」→ 质量空转）：
 *   R8-C11 把 `scripts/assert-env-docs.mjs` 从「61=61 假绿」修成「83=83 真覆盖」，
 *   但全仓 0 个自动化调用者：`.github/workflows/*.yml` 无、三个 `package.json` 无、
 *   `server/tests/**` 无。唯一的「引用」是 `config-host.test.ts` 的一句注释
 *   「CI 的 assert-env-docs 会据此对账」—— CI 根本不跑它，属于假陈述。
 *   闸修好了却不接线：env.ts 新增一个键、README 少写一行，CI 照样全绿。
 *
 * 本判据：
 *   1) 在仓库上真跑一次闸，断言 exit 0（把它接进 `npm run test:unit` 的执行面）；
 *   2) 用迷你夹具仓库证明闸「能红」——缺键 exit 1 且点名键、补键 exit 0、
 *      .gitignore 里被注释掉的忽略行不算（否则闸就退化成永真闸）。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const SCRIPT = path.join(repoRoot, 'scripts', 'assert-env-docs.mjs');
const NL = '\n';

const created: string[] = [];
afterEach(() => {
  while (created.length > 0) rmSync(created.pop() as string, { recursive: true, force: true });
});

/** 造一个最小仓库：脚本 + env.ts + README + .gitignore（闸只读这四样）。 */
function makeMiniRepo(envKeys: string[], readmeKeys: string[], ignoreLine: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'env-docs-'));
  created.push(root);
  mkdirSync(path.join(root, 'scripts'), { recursive: true });
  mkdirSync(path.join(root, 'server', 'src', 'config'), { recursive: true });
  copyFileSync(SCRIPT, path.join(root, 'scripts', 'assert-env-docs.mjs'));

  const fields = envKeys.map((k) => `  ${k}: z.string(),`).join(NL);
  writeFileSync(
    path.join(root, 'server', 'src', 'config', 'env.ts'),
    ['import { z } from zod;', 'export const envSchema = z.object({', fields, '});', ''].join(NL),
  );

  const rows = readmeKeys.map((k) => `| \`${k}\` | 说明 |`).join(NL);
  writeFileSync(
    path.join(root, 'README.md'),
    ['# fixture', '', '## 环境变量', '', '| 名称 | 说明 |', '|---|---|', rows, '', '## 其它', '', '- x', ''].join(NL),
  );

  writeFileSync(path.join(root, '.gitignore'), `${ignoreLine}${NL}`);
  return root;
}

const run = (root: string) =>
  spawnSync(process.execPath, [path.join(root, 'scripts', 'assert-env-docs.mjs')], {
    cwd: root,
    encoding: 'utf8',
    timeout: 30_000,
  });

describe('接线：仓库实跑 assert-env-docs 必须绿', () => {
  it('node scripts/assert-env-docs.mjs exit 0 且报 OK（README env 表 = env.ts schema）', () => {
    const r = spawnSync(process.execPath, [SCRIPT], { cwd: repoRoot, encoding: 'utf8', timeout: 30_000 });
    expect(r.status, `stderr: ${r.stderr}\nstdout: ${r.stdout}`).toBe(0);
    expect(r.stdout).toContain('OK: README env 表与 env.ts schema');
  });
});

describe('自证：闸能红（否则就是永真闸）', () => {
  it('README 缺一行 → exit 1 且点名缺失键', () => {
    const root = makeMiniRepo(['FIXTURE_ALPHA_KEY', 'FIXTURE_BETA_KEY'], ['FIXTURE_BETA_KEY'], 'desktop/release/');
    const r = run(root);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('README 环境变量表缺失: FIXTURE_ALPHA_KEY');
  });

  it('补齐缺失键 → exit 0（能红也要能绿）', () => {
    const root = makeMiniRepo(['FIXTURE_ALPHA_KEY'], ['FIXTURE_ALPHA_KEY'], 'desktop/release/');
    const r = run(root);
    expect(r.status, `stderr: ${r.stderr}`).toBe(0);
    expect(r.stdout).toContain('OK:');
  });

  it('README 多写一个 schema 里没有的键 → exit 1（防「多写也行」的松闸）', () => {
    const root = makeMiniRepo(['FIXTURE_ALPHA_KEY'], ['FIXTURE_ALPHA_KEY', 'FIXTURE_GHOST_KEY'], 'desktop/release/');
    const r = run(root);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('README 环境变量表多余: FIXTURE_GHOST_KEY');
  });

  it('.gitignore 的忽略行被注释掉 → exit 1（注释行不算）', () => {
    const root = makeMiniRepo(['FIXTURE_ALPHA_KEY'], ['FIXTURE_ALPHA_KEY'], '# desktop/release/');
    const r = run(root);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('.gitignore 未忽略 desktop/release');
  });

  it('env.ts 解析到 0 个键 → exit 2（解析口径失效不算通过）', () => {
    const root = makeMiniRepo([], ['FIXTURE_ALPHA_KEY'], 'desktop/release/');
    const r = run(root);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('解析到 0 个 schema 键');
  });
});
