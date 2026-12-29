/**
 * 基线重锚 · root 解析口径判据（R121-C1）。
 *
 * 由来（轮 120 自用验用踩坑 · 已回滚，另立 R120-C2）：
 *   `scripts/reanchor-baseline.mjs` 的 root 是
 *   `resolve(argOf(argv,'root') ?? REPO_ROOT)` —— 缺 `--root=` 时兜底到**脚本自身所在仓库**，
 *   而**完全不看进程 cwd**。后果（轮 121 实测复现）：
 *   把夹具建在 cwd 下、只传 cwd 不传 `--root=`（最自然的用法）→ 脚本照读真实仓库的
 *   `.self-upgrade/baseline.json`（815 条），夹具被彻底无视，输出 25 drift / 2 missing，
 *   与夹具毫无关系。轮 120 的自用验用就是踩在这里：`--apply-drop-missing` 差点落到真实
 *   baseline 上（已 `git checkout` 回滚）。
 *
 *   `REPO_ROOT` 兜底本身是**正确**的：`gate-self-tests.test.ts` 以 `cwd=repoRoot`
 *   调 `--self-test`，且 `--self-test` 分支在 main 之前就 return（不依赖 cwd）。
 *   所以本判据锁的是「口径」，不是「改兜底」。
 *
 * 口径（三条，缺一不可）：
 *  1. **cwd 相对（新）**：`cwd` 本身是仓库根（含 `.self-upgrade/` 或 `server/`）→
 *     缺 `--root=` 时以 cwd 为准（尊重调用方的 cwd）；
 *  2. **绝不误打真实 baseline**：`cwd` 是仓库根但**不是**仓库根、且没有 `.self-upgrade/`
 *     → 必须回落到 REPO_ROOT，且**不得**读到 cwd 夹具之外的东西；
 *  3. **显式 `--root=` 优先级最高**：传了 `--root=` 时 cwd 完全不参与。
 *
 * 反向探针：用例 ① 在改动前必红（旧实现读 815 条真实基线、夹具被无视）；
 * 用例 ②③ 是**保住既有正确行为**的护栏（改兜底不能把 gate-self-tests 弄红）。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const SCRIPT = path.join(repoRoot, 'scripts', 'reanchor-baseline.mjs');
const REAL_BASELINE = path.join(repoRoot, '.self-upgrade', 'baseline.json');

const run = (args, cwd) =>
  spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8', timeout: 120_000 });

/** 夹具：cwd 即仓库根，含 server/tests/live.test.ts + 一条已删除文件的基线条目。 */
function fixture() {
  const dir = mkdtempSync(path.join(tmpdir(), 'codelens-r121-root-'));
  mkdirSync(path.join(dir, 'server', 'tests'), { recursive: true });
  writeFileSync(path.join(dir, 'server', 'tests', 'live.test.ts'), 'export const a = 1;\n', 'utf8');
  const baselinePath = path.join(dir, '.self-upgrade', 'baseline.json');
  mkdirSync(path.dirname(baselinePath), { recursive: true });
  writeFileSync(baselinePath, JSON.stringify({
    createdAt: '2026-01-01T00:00:00.000Z',
    allowed: ['src/x.ts'],
    judge: 'tests/live.test.ts',
    allowedHashes: { 'src/x.ts': 'deadbeef' },
    protected: { 'tests/gone.test.ts': 'f'.repeat(64) },
    preexistingDirty: [],
  }, null, 2), 'utf8');
  return { dir, baselinePath };
}

const cleanup = (dir) => rmSync(dir, { recursive: true, force: true });

describe('R121-C1 · reanchor-baseline 的 root 解析口径（cwd vs REPO_ROOT）', () => {
  it('① 只传 cwd（仓库根，带 .self-upgrade/）不传 --root= → 读 cwd 夹具，不读真实 baseline', () => {
    const { dir } = fixture();
    try {
      const realBefore = readFileSync(REAL_BASELINE, 'utf8');
      const r = run(['--check'], dir);
      const realAfter = readFileSync(REAL_BASELINE, 'utf8');

      // 读的是夹具：基线 1 条 / 现扫 1 条 / missing 点名夹具条目
      expect(r.stdout, `stdout:${r.stdout}\nstderr:${r.stderr}`).toContain('基线 1 条');
      expect(r.stdout).toContain('tests/gone.test.ts');
      expect(r.status).toBe(1); // missing 存在 → --check 诚实报红

      // 真实 baseline 一字未动
      expect(realAfter).toBe(realBefore);
    } finally {
      cleanup(dir);
    }
  });

  it('② cwd 不是仓库根（无 .self-upgrade/ 与 server/）→ 回落 REPO_ROOT，不静默扫错盘', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'codelens-r121-noroot-'));
    try {
      const r = run(['--check'], dir);
      // 回落到真实仓库：读到的基线远多于 1 条（真实基线 800+ 条），且不出现夹具条目
      expect(r.stdout, `stdout:${r.stdout}\nstderr:${r.stderr}`).toContain('基线重锚体检');
      expect(r.stdout).not.toContain('tests/gone.test.ts');
      const m = /基线 (\d+) 条/.exec(r.stdout);
      expect(m, `未能读出基线条数：${r.stdout.slice(0, 200)}`).not.toBeNull();
      expect(Number(m[1])).toBeGreaterThan(100);
    } finally {
      cleanup(dir);
    }
  });

  it('③ 显式 --root= 优先级最高（cwd 有夹具也不抢）', () => {
    const a = fixture();
    const b = fixture();
    try {
      // cwd = a，但 --root= 指向 b：必须读 b
      writeFileSync(path.join(b.dir, 'server', 'tests', 'only-b.test.ts'), 'export const b = 1;\n', 'utf8');
      const r = run(['--check', `--root=${b.dir}`], a.dir);
      expect(r.stdout, `stdout:${r.stdout}\nstderr:${r.stderr}`).toContain('现扫 2 条');
      expect(r.stdout).toContain('tests/only-b.test.ts');
    } finally {
      cleanup(a.dir);
      cleanup(b.dir);
    }
  });

  it('④ --self-test 不依赖 cwd（gate-self-tests 以 cwd=repoRoot 调用，必须照旧 PASS）', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'codelens-r121-selftest-'));
    try {
      const r = run(['--self-test'], dir);
      expect(r.status, `stdout:${r.stdout}\nstderr:${r.stderr}`).toBe(0);
      expect(r.stdout).toContain('[PASS] 基线重锚工具自证');
    } finally {
      cleanup(dir);
    }
  });
});
