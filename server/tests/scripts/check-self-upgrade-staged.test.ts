/**
 * B-3 守卫接线（R119-C1）：`.self-upgrade/` 暂存区排除闸必须真的被执行。
 *
 * 诊断（轮 119 · 方向一「以逻辑审质量」→ 质量空转）：
 *   守卫 `scripts/check-self-upgrade-staged.mjs` 写得是对的（实测能红能绿），
 *   `.githooks/pre-commit` 也写对了（转发到守卫），但**三层链路断在最后一层**：
 *     - `core.hooksPath` 未设置 → `.githooks/pre-commit` 从未被 git 调用；
 *     - `.git/hooks/pre-commit` 不存在 → 默认 hook 也没有；
 *     - `.github/workflows/ci.yml` / `nightly.yml` 0 命中 → CI 不直接跑这道闸；
 *     - `server/tests/**` 0 命中 → 也没有判据 spawn 它。
 *   结论：这是一道「存在但不生效」的闸 —— R9-RC-C1 事故目录（`.self-upgrade/` 运行态
 *   产物被误提交）的规则化排除，实际上仍然靠人记得别 `git add`。
 *   （根 package.json 有 `check:self-upgrade-staged` 入口，但没有任何自动化调用者。）
 *
 * 本判据做两件事（缺闸即补闸）：
 *   1) **CI 可达性断言**：存在一条 CI 真会跑的通道（ci.yml 直接 run 某条命令，
 *      或 tests/** 里的判据 spawn 它 —— 后者经 `npm run test:unit` 进 CI）。
 *      → 本文件自身就是那条通道（下方行为断言真 spawn 守卫）。
 *   2) **行为断言**（临时仓库跑真守卫）：能红（暂存 `.self-upgrade/` → exit 1）、
 *      能绿（暂存普通文件 → exit 0）、同名前缀不误拦（`.self-upgrade2/` → exit 0）。
 *      → 证明判据非恒真：守卫退化时这些断言必红。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const GUARD = path.join(repoRoot, 'scripts', 'check-self-upgrade-staged.mjs');
const GUARD_REL = 'scripts/check-self-upgrade-staged.mjs';

const created: string[] = [];
afterEach(() => {
  while (created.length > 0) rmSync(created.pop() as string, { recursive: true, force: true });
});

const git = (args: string[], cwd: string) =>
  spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 30_000 });

/** 造一个最小 git 仓库并返回路径。 */
function makeRepo(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'b3-guard-'));
  created.push(root);
  git(['init', '-q'], root);
  git(['config', 'user.email', 'probe@example.invalid'], root);
  git(['config', 'user.name', 'probe'], root);
  mkdirSync(path.join(root, 'src'), { recursive: true });
  writeFileSync(path.join(root, 'src', 'a.ts'), 'export const a = 1;\n');
  git(['add', 'src/a.ts'], root);
  git(['commit', '-q', '-m', 'init'], root);
  return root;
}

const runGuard = (root: string) =>
  spawnSync(process.execPath, [GUARD], { cwd: root, encoding: 'utf8', timeout: 30_000 });

describe('B-3 守卫：接线断言（存在真会跑它的执行者，且 hook 侧断链已被判据兜住）', () => {
  it('守卫脚本受跟踪（没跟踪的守卫 = 随时可被删）', () => {
    const r = git(['ls-files', GUARD_REL], repoRoot);
    expect(r.stdout.trim(), `stderr: ${r.stderr}`).toBe(GUARD_REL);
  });

  it('CI 里存在跑 test:unit 的步骤（本判据所在通道 → 守卫在 CI 中被真 spawn）', () => {
    const ci = readFileSync(path.join(repoRoot, '.github', 'workflows', 'ci.yml'), 'utf8');
    expect(/run:\s*npm run test:unit/.test(ci), 'ci.yml 里没有 test:unit 步骤').toBe(true);
  });

  it('hook 侧断链是已知事实（core.hooksPath 未设置）→ 必须有 CI 侧执行者兜住', () => {
    const ci = readFileSync(path.join(repoRoot, '.github', 'workflows', 'ci.yml'), 'utf8');
    const nightly = readFileSync(path.join(repoRoot, '.github', 'workflows', 'nightly.yml'), 'utf8');
    // 本仓库 `.githooks/pre-commit` 存在但 core.hooksPath 未设置 → hook 从未被 git 调用。
    // 若 hook 侧真的接上了（配置进仓库），这条断言可放宽；当前必须由 CI/判据兜住。
    const hookConfigured = git(['config', '--get', 'core.hooksPath'], repoRoot).status === 0;
    const ciSide =
      ci.includes('check:self-upgrade-staged') ||
      ci.includes(GUARD_REL) ||
      /run:\s*npm run test:unit/.test(ci) ||
      nightly.includes(GUARD_REL);
    expect(
      hookConfigured || ciSide,
      'hook 没接上（core.hooksPath 未设置）且 CI 侧无执行者 → 这道闸完全休眠',
    ).toBe(true);
  });
});

describe('B-3 守卫：行为断言（临时仓库跑真守卫，判据非恒真）', () => {
  it('暂存普通文件 → exit 0（放行）', () => {
    const root = makeRepo();
    writeFileSync(path.join(root, 'src', 'b.ts'), 'export const b = 2;\n');
    git(['add', 'src/b.ts'], root);
    const r = runGuard(root);
    expect(r.status, `stderr: ${r.stderr}\nstdout: ${r.stdout}`).toBe(0);
  });

  it('暂存 .self-upgrade/ 下文件 → exit 1（拦下，这是闸的存在意义）', () => {
    const root = makeRepo();
    mkdirSync(path.join(root, '.self-upgrade'), { recursive: true });
    writeFileSync(path.join(root, '.self-upgrade', 'x.jsonl'), '{"k":1}\n');
    git(['add', '.self-upgrade/x.jsonl'], root);
    const r = runGuard(root);
    expect(r.status, `stdout: ${r.stdout}`).toBe(1);
    expect(r.stderr).toContain('.self-upgrade/');
  });

  it('同名前缀但不属该目录（.self-upgrade2/）→ exit 0（不误拦）', () => {
    const root = makeRepo();
    mkdirSync(path.join(root, '.self-upgrade2'), { recursive: true });
    writeFileSync(path.join(root, '.self-upgrade2', 'y.jsonl'), '{"k":2}\n');
    git(['add', '.self-upgrade2/y.jsonl'], root);
    const r = runGuard(root);
    expect(r.status, `stderr: ${r.stderr}`).toBe(0);
  });
});
