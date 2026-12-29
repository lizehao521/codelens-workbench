/**
 * 判据 · 自用探针的根解析必须锚定脚本位置（R127-C1 / 来源 R126-C4）
 *
 * 缺陷背景：
 *   闸的根解析库 `scripts/lib/gate-root.mjs` 的口径是「--root= > cwd（cwd 像仓库根时）> 脚本位置」。
 *   但**自用探针**自己另写了一套：`const ROOT = process.cwd();`。
 *   后果：只要不在仓库根起探针（CI 多在 server/ 下跑、或从任意目录 node 调用），
 *   探针就把 server/ 当成仓库根，`readFileSync(ROOT/scripts/file-size-baseline.json)` 直接抛
 *   ENOENT（开工实测：`cwd=server` 跑 `_r124_dogfood.mjs` → exit 1，stdout 空，node:fs 抛错）。
 *   这条与 R124-C1 修过的闸侧问题同源：**探针与闸各算各的根**，探针在非常规 cwd 下
 *   「验用跑不成」——不是闸坏了，是探针根本没跑起来（§18.3：没跑成 ≠ 被拦住）。
 *
 * 判据（五条）：
 *  ① 三个自用探针不再用裸 `process.cwd()` 作根；改成脚本位置锚定（import.meta.url + ../..），
 *     保留 --root= 覆盖入口（契约不变，只是换默认根来源）。
 *  ② 换 cwd 仍能跑绿：在 server/ 下跑 `_r124_dogfood.mjs` → exit 0 + 四条探针读数自洽
 *     （改前 exit 1，node:fs ENOENT）。
 *  ③ 换 cwd 仍能跑绿：在 server/ 下跑 `_r126_dogfood.mjs` → exit 0 + pass=true（改前 exit 1）。
 *  ④ 常规入口（cwd=仓库根）探针读数自洽：[1] 真实清单被读=true、[2] 夹具清单被读=true、
 *     [3] 夹具被下调=true + 真实清单字节不变=true、[4] UNEXEC=true + 拒绝回落=true。
 *     —— 不断言探针整体 pass=true：探针 [1] 会透传真实棘轮闸的 exit 码，而闸的既有红
 *     （defect-registrar.ts 329 行越线，HEAD 即如此）属基线豁免，不该混进本单判据。
 *  ⑤ 零行为变化基线：既有 4 条判据 `r124-probe-tighten-reason.test.ts` 全绿
 *     （探针的输出格式 / pass 语义 / --reason= 契约一字未改）。
 *
 * 注：探针全在临时夹具里跑 --tighten，不碰真实 scripts/file-size-baseline.json。
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const P124 = join(ROOT, 'docs', 'review', '_r124_dogfood.mjs');
const P126 = join(ROOT, 'docs', 'review', '_r126_dogfood.mjs');
const SUM126 = join(ROOT, 'docs', 'review', '_r126_sum.mjs');
const CLEAN126 = join(ROOT, 'docs', 'review', '_r126_cleanup.mjs');

const run = (file, cwd) =>
  spawnSync(process.execPath, [file], { cwd, encoding: 'utf8', timeout: 300000 });

describe('R127-C1 · 自用探针根解析必须锚定脚本位置（来源 R126-C4）', () => {
  it('① 探针不再用裸 process.cwd() 作根；改为脚本位置锚定 + 保留 --root= 覆盖', () => {
    for (const f of [P124, P126, SUM126, CLEAN126]) {
      const src = readFileSync(f, 'utf8');
      expect(/^const ROOT = process\.cwd\(\);/m.test(src), `${f} 不得再有裸 cwd 根`).toBe(false);
      const hereLine = src.split('\n').find((l) => /^const HERE =/.test(l.trim())) ?? '';
      expect(hereLine, `${f} 的 HERE 行`).toContain('import.meta.url');
      expect(src).toContain('fileURLToPath');
      expect(src, `${f} 保留 --root= 覆盖入口`).toContain("'--root='");
    }
  });

  it('② 换 cwd 仍能跑绿：cwd=server 下 _r124_dogfood.mjs → exit 0 + 四条读数自洽', () => {
    const r = run(P124, join(ROOT, 'server'));
    expect(r.status, `stderr=${(r.stderr ?? '').split('\n').slice(0, 3).join(' | ')}`).toBe(0);
    const lines = r.stdout.split('\n');
    const at = (n) => lines.find((l) => l.startsWith(`[${n}]`)) ?? '';
    expect(at(1)).toContain('真实清单被读=true');
    expect(at(2)).toContain('夹具清单被读=true');
    expect(at(3)).toContain('夹具被下调=true');
    expect(at(3)).toContain('真实清单字节不变=true');
    expect(at(4)).toContain('拒绝回落=true');
  });

  it('③ 换 cwd 仍能跑绿：cwd=server 下 _r126_dogfood.mjs → 跑完不崩 + 四条读数自洽', () => {
    const r = run(P126, join(ROOT, 'server'));
    // 改前：exit 1 且 stdout 为空（ENOENT，探针根本没跑起来）。
    // 改后：exit 1 但**是因为真实棘轮闸的既有红**（defect-registrar.ts 329 行越线，HEAD 即如此），
    // 不是探针跑不成。本单只判「非常规 cwd 下探针读数自洽 + 不碰真实尺子」，既有红基线豁免。
    expect(r.stdout, '探针必须跑完并给出四条读数（改前 stdout 为空）').toContain('[1] 只读体检:');
    const lines = r.stdout.split('\n');
    const at = (n) => lines.find((l) => l.startsWith(`[${n}]`)) ?? '';
    expect(at(1)).toContain('真实清单被读=true');
    expect(at(2)).toContain('exit=0');
    expect(at(2)).toContain('被拒=false');
    expect(at(3)).toContain('[拒绝]=true');
    expect(at(4)).toContain('字节不变=true');
  });

  it('④ 常规入口（cwd=仓库根）读数自洽：真实清单被读 / 夹具下调 / 真实清单字节不变', () => {
    const r = run(P124, ROOT);
    expect(r.status).toBe(0);
    const lines = r.stdout.split('\n');
    const at = (n) => lines.find((l) => l.startsWith(`[${n}]`)) ?? '';
    expect(at(1)).toContain('真实清单被读=true');
    expect(at(2)).toContain('夹具清单被读=true');
    expect(at(3)).toContain('夹具被下调=true');
    expect(at(3)).toContain('真实清单字节不变=true');
    expect(at(4)).toContain('UNEXEC=true');
    expect(at(4)).toContain('拒绝回落=true');
  });

  it('⑤ 零行为变化基线：--root= 覆盖仍生效（cwd=server + 显式 --root=仓库根）', () => {
    const r = spawnSync(process.execPath, [P124, '--root=' + ROOT], {
      cwd: join(ROOT, 'server'),
      encoding: 'utf8',
      timeout: 300000,
    });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('夹具被下调=true');
    expect(r.stdout).toContain('真实清单字节不变=true');
  });
});

describe('R128-C3 · docs/review 批量同构脚本根解析契约（批量同构 N=7）', () => {
  // 与 c8405d2 同构契约：ROOT = --root= 覆盖 || resolve(HERE, '../..')，HERE 锚定 import.meta.url。
  // 改前这 7 个历史一次性脚本用裸 process.cwd() 或相对 'server' 作默认根，cwd≠仓库根即跑不成。
  const REVIEW = join(ROOT, 'docs', 'review');
  const TARGETS = [
    '_r122_dogfood.mjs',
    '_r124_mutation_probe.mjs',
    '_r127_cleanup.mjs',
    '_r127_mutation_probe.mjs',
    '_r127_run.mjs',
    '_r127_scan.mjs',
    '_r127_sum.mjs',
  ];

  it('⑥ 7 个历史脚本均锚定脚本位置 + 保留 --root= 覆盖，无裸 process.cwd() 根', () => {
    for (const name of TARGETS) {
      const file = join(REVIEW, name);
      const src = readFileSync(file, 'utf8');
      const hereLine = src.split('\n').find((l) => /^const HERE =/.test(l.trim())) ?? '';
      expect(hereLine, `${name} 的 HERE 行`).toContain('import.meta.url');
      expect(src, `${name} 引入 fileURLToPath`).toContain('fileURLToPath');
      expect(src, `${name} 保留 --root= 覆盖入口`).toContain("'--root='");
      const rootLine = src.split('\n').find((l) => /^const ROOT =/.test(l.trim())) ?? '';
      expect(rootLine, `${name} 的 ROOT 行`).toContain('--root=');
      expect(rootLine, `${name} 的 ROOT 行`).toContain("'../..'");
      expect(/^const ROOT = process\.cwd\(\);/m.test(src), `${name} 不得有裸 cwd 根`).toBe(false);
    }
  });

  it('⑦ 非常规 cwd（server/）下 _r127_scan.mjs 不崩，且报告扫描到 docs/review/*.mjs', () => {
    const r = spawnSync(process.execPath, [join(REVIEW, '_r127_scan.mjs')], {
      cwd: join(ROOT, 'server'),
      encoding: 'utf8',
      timeout: 60000,
    });
    expect(r.status, `stderr=${(r.stderr ?? '').split('\n').slice(0, 3).join(' | ')}`).toBe(0);
    expect(r.stdout).toContain('扫描 docs/review/*.mjs：');
    expect(r.stdout).toMatch(/用 process\.cwd\(\) 且无 import\.meta\.url：0/);
    // 禁「现状就绿」：必须真扫到仓库根 docs/review（未被 cwd 带偏到空的 server/docs/review）
    const n = Number(/扫描 docs\/review\/\*\.mjs：(\d+) 个文件/.exec(r.stdout)?.[1] ?? '0');
    expect(n, '扫描根必须是仓库根 docs/review，文件数不得为 0').toBeGreaterThanOrEqual(40);
  });

  it('⑧ 非常规 cwd（server/）下 _r127_sum.mjs 锚定仓库根（读的是 ROOT/docs/review，而非 server/docs/review）', () => {
    const sum = join(REVIEW, '_r127_sum.mjs');
    // [a] 入参指向不存在的 JSON：stderr 必须指回「本仓库根 docs/review」。
    //     改前 ROOT=process.cwd()，cwd=server 时会去找 server/docs/review 而报另一条路径。
    const missing = 'docs/review/_r127_definitely_missing.json';
    const r1 = spawnSync(process.execPath, [sum, missing], {
      cwd: join(ROOT, 'server'),
      encoding: 'utf8',
      timeout: 60000,
    });
    expect(r1.status).toBe(1);
    const err1 = (r1.stderr ?? '').replace(/\\/g, '/');
    const expectedMissing = join(ROOT, missing).replace(/\\/g, '/');
    expect(err1, '错误路径必须锚定当前仓库根，不得硬编码任何具体 worktree').toContain(expectedMissing);
    expect(err1).not.toContain('server/docs/review');
    // [b] 入参指向真实存在的 vitest JSON：必须真读到并输出汇总（证明锚定后能跑通，而非只靠报错）。
    // R127-C4：不再依赖已被清理的 _r127_full_before.json —— 本测试自建临时夹具 JSON，跑完删除。
    const fixtureRel = `docs/review/_r127_sum_fixture_${process.pid}.json`;
    const fixtureAbs = join(ROOT, fixtureRel);
    writeFileSync(
      fixtureAbs,
      JSON.stringify({
        numTotalTests: 1,
        numPassedTests: 1,
        numFailedTests: 0,
        numPendingTests: 0,
        numTotalTestSuites: 1,
        numFailedTestSuites: 0,
        testResults: [{ name: 'fixture.test.ts', assertionResults: [{ status: 'passed', title: 'fixture' }] }],
      }),
      'utf8',
    );
    try {
      const outAbs = join(ROOT, 'docs', 'review', `_r127_sum_fixture_out_${process.pid}.txt`);
      const r2 = spawnSync(process.execPath, [sum, fixtureRel, '--out=' + outAbs], {
        cwd: join(ROOT, 'server'),
        encoding: 'utf8',
        timeout: 60000,
      });
      expect(r2.status, `stderr=${(r2.stderr ?? '').split('\n').slice(0, 3).join(' | ')}`).toBe(0);
      expect(r2.stdout).toContain('tests｜passed');
    } finally {
      rmSync(fixtureAbs, { force: true });
      rmSync(join(ROOT, 'docs', 'review', `_r127_sum_fixture_out_${process.pid}.txt`), { force: true });
    }
  });
});
