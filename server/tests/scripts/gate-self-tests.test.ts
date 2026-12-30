/**
 * 闸门自证接线（R9-C1）：`--self-test` 不能是没人按的扳机。
 *
 * 诊断（轮 9 · 方向一「以逻辑审质量」→ 质量空转）：
 *   多道闸各自带 `--self-test`（覆盖率地板 / 行数棘轮 / C1 元数据 / UI 静态），
 *   但 `.github/workflows/*.yml` 0 命中、三个 `package.json` 0 命中、
 *   `server/tests/**` 0 命中 —— 自证从来没有自动化执行者。后果：夹具改名、
 *   自证断言被改松、CLI 接线断掉时，闸在 CI 里照样报 PASS（自证是装饰）。
 *
 * 本判据做两件事（缺闸即补闸）：
 *   1) 真的 spawn 每个 `--self-test`，断言 exit 0 且输出其 `[PASS]` 行
 *      → 自证可跑、可判红（CI 的 `npm run test:unit` 会执行本文件）；
 *   2) 递归扫描 `scripts/` 与 `client/scripts/` 下凡出现 `--self-test` 的
 *      `.mjs`，任何新闸漏接进清单 → 红（防「带自证但没人跑」复发）。
 *
 * 例外（R9-Q4，本轮登记不接）：`client/scripts/check-ui-static.mjs --self-test`
 * 有**写盘副作用** —— 它把受跟踪的 `client/scripts/ui-static-baseline.json` 先写成
 * `deadbeef`（让第三条判红），再在 finally 里用新的 `updatedAt` 写回真值。
 * 接线 = 每次跑 vitest 都改盘（非 hermetic）。`client/` 不在轮 9 写范围，
 * 无法在 client/scripts 把它改成「夹具基线写 tmp」→ 记进 KNOWN_UNWIRED 并写明理由。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');

/** 闸 → 自证成功行片段（照各闸自证输出抄；改文案会在这里红，逼同步改判据）。 */
const SELF_TEST_GATES = [
  { id: 'coverage-floor', script: 'scripts/check-coverage-floor.mjs', pass: '[PASS] 覆盖率地板闸自证' },
  { id: 'file-size-ratchet', script: 'scripts/check-file-size.mjs', pass: '[PASS] 行数棘轮闸自证' },
  { id: 'task-metadata', script: 'scripts/check-task-metadata.mjs', pass: '[PASS] self-test' },
  { id: 'reanchor-baseline', script: 'scripts/reanchor-baseline.mjs', pass: '[PASS] 基线重锚工具自证' },
  { id: 'api-contract', script: 'scripts/check-api-contract.mjs', pass: '[PASS] 自证 ①' },
  { id: 'code-shape', script: 'scripts/check-code-shape.mjs', pass: '[PASS] 代码形态棘轮自证' },
];

/** 已知带自证但**故意不接线**的脚本 → 理由（新增项必须写清原因，否则就是忘了接）。 */
const KNOWN_UNWIRED: Record<string, string> = {
  'client/scripts/check-ui-static.mjs':
    '自证改写受跟踪的 client/scripts/ui-static-baseline.json（updatedAt 每次变）→ 接线会让每次测试都改盘；client/ 不在本轮写范围',
};

const runSelfTest = (rel: string) =>
  spawnSync(process.execPath, [path.join(repoRoot, rel), '--self-test'], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 60_000,
  });

/** 递归收集目录下的 .mjs（仓库相对 posix 路径）。 */
function collectMjs(rel: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(path.join(repoRoot, rel), { withFileTypes: true })) {
    const child = `${rel}/${entry.name}`;
    if (entry.isDirectory()) {
      collectMjs(child, acc);
      continue;
    }
    if (entry.name.endsWith('.mjs')) acc.push(child);
  }
  return acc;
}

describe('闸门自证接线：每个 --self-test 都必须有自动化执行者', () => {
  for (const gate of SELF_TEST_GATES) {
    it(`${gate.id} --self-test 退出 0 且输出「${gate.pass}」`, () => {
      const r = runSelfTest(gate.script);
      expect(r.status, `stderr: ${r.stderr}\nstdout: ${r.stdout}`).toBe(0);
      expect(r.stdout).toContain(gate.pass);
    });
  }
});

describe('接线清单不得漏闸：凡支持 --self-test 的脚本都必须在清单里', () => {
  const withSelfTest = [...collectMjs('scripts'), ...collectMjs('client/scripts')].filter((rel) =>
    readFileSync(path.join(repoRoot, rel), 'utf8').includes('--self-test'),
  );

  it('扫描面非空（扫到 0 个 = 口径失效，不算通过）', () => {
    expect(withSelfTest.length).toBeGreaterThan(0);
  });

  it('新闸带自证但没接线 → 红（进 SELF_TEST_GATES，或进 KNOWN_UNWIRED 并写明理由）', () => {
    expect(withSelfTest.sort()).toEqual(
      [...SELF_TEST_GATES.map((g) => g.script), ...Object.keys(KNOWN_UNWIRED)].sort(),
    );
  });

  it('KNOWN_UNWIRED 不得腐烂：每一项都真的带 --self-test，且理由非空', () => {
    for (const rel of Object.keys(KNOWN_UNWIRED)) {
      expect(withSelfTest).toContain(rel);
      expect(KNOWN_UNWIRED[rel].length).toBeGreaterThan(10);
    }
  });
});
