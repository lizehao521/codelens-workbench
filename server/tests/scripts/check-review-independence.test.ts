/**
 * 评审独立性闸判据（R8-C1 · v2.86.0）
 *
 * 诊断（本轮实测）：
 *   ① `package.json` 的 check 类入口只有 arch-drift/change-forms/config/doc-refs/env-docs/ledger/
 *      version-generated/version-ssot 八项 —— **没有任何一条闸管独立性**；
 *   ② `grep -rn refutation docs/review/*.md CAPABILITY-LEDGER.md` = 0 命中；
 *   ③ `docs/review/` 下没有 D2 载体目录 —— 红队/蓝军的两个读数只活在仓库外的评审目录，
 *      于是"独立性做过"变成一句无法复核的话（谁都能事后说"当时是 D2"）。
 *
 * 本判据钉住 5 项机检（R1 轮次发现 / R2 权限面派生 / R3 独立性声明 / R4 强度匹配 / R5 D2 记录四件套），
 * 并用 5 个夹具证明它是闸：缺记录 / 缺蓝军读数 / 触及权限面却声明 D0s / 漏列权限面 →
 * exit 1；普通修复轮写清理由的 D0s → exit 0（防"一律要求 D2"的过度收紧）。
 *
 * 派生口径（不接收自我声明）：触及权限面＝该轮 diff 命中写范围/写意图/审批/契约类路径，
 * 或 `server/src/tools/**` 的新增行里出现 `category: 'file'`。
 */
import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const script = path.join(repoRoot, 'scripts', 'check-review-independence.mjs');

const run = (args: string[], cwd = repoRoot) =>
  spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', timeout: 60_000 });

const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 'fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: 'fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
};

/** 造一个最小夹具仓库：一个基线提交 + 每轮一提交一 tag。 */
function fixtureRepo(rounds: Array<{ version: string; files: Record<string, string>; changelog: string; d2?: string }>) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'd2gate-'));
  const git = (args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: GIT_ENV });
  git(['init', '-q', '-b', 'main']);
  writeFileSync(path.join(dir, 'baseline.txt'), 'base\n');
  git(['add', '.']);
  git(['commit', '-q', '-m', 'base']);
  const sections: string[] = [];
  for (const r of rounds) {
    for (const [rel, body] of Object.entries(r.files)) {
      mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      writeFileSync(path.join(dir, rel), body);
    }
    sections.unshift(`## [${r.version}] - 2026-12-25\n\n${r.changelog}\n`);
    writeFileSync(path.join(dir, 'CHANGELOG.md'), `# 日志\n\n${sections.join('\n')}`);
    if (r.d2 !== undefined) {
      mkdirSync(path.join(dir, 'docs', 'review', 'd2'), { recursive: true });
      writeFileSync(path.join(dir, 'docs', 'review', 'd2', `v${r.version}.md`), r.d2);
    }
    git(['add', '.']);
    git(['commit', '-q', '-m', `round ${r.version}`]);
    git(['tag', `v${r.version}`]);
  }
  return dir;
}

const D2_OK = (surface: string) => `# D2 记录 · v0.1.0

## 1. 红队身份
独立实例（非生产者），只读，未参与本轮实现。

## 2. 红队结论与分数
分数：83（试点可入库）。结论：未击破词法矩阵。

## 3. 蓝军结论与分数
分数：84.35。结论：与红队分歧 1.35 分，两个读数都留档。

## 4. 裁决与逐击处置
- A-1：不改。理由：审计台账是拒绝事件载体，加锁会自噬。
- A-2：修。理由：见 v0.1.0。

## 5. 权限面清单
- ${surface}
`;

describe('check:review-independence · 评审独立性', () => {
  it('仓库当前 PASS：31 轮 / 5 个权限面轮 / 31 条独立性声明', () => {
    const r = run([]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(/PASS：\d+\/\d+ 项通过/);
    expect(r.stdout).toMatch(/R1 轮次发现[\s\S]*31 轮/);
    expect(r.stdout).toMatch(/R2 权限面派生[\s\S]*5 个权限面轮/);
    expect(r.stdout).not.toContain('[FAIL]');
  });

  it('--json：ok=true、rounds=31、surfaceRounds=5、十一张 D2 记录全合规（v2.88.8 补记 R150 并入）', () => {
    const r = run(['--json']);
    expect(r.status).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.ok).toBe(true);
    expect(out.rounds).toBe(31);
    expect(out.surfaceRounds).toBe(5);
    expect(out.d2Records.sort()).toEqual(['v2.82.1', 'v2.83.0', 'v2.85.1', 'v2.88.1', 'v2.88.2', 'v2.88.3', 'v2.88.4', 'v2.88.5', 'v2.88.6', 'v2.88.7', 'v2.88.8']);
    for (const round of out.roundDetails) expect(round.declaration).toMatch(/^D(2|0s)/);
  });

  it('反假绿：D2 记录必须真的被读（分数段抽不到数字/「未评分+理由」即 FAIL）', () => {
    const dir = fixtureRepo([
      {
        version: '0.1.0',
        files: { 'server/src/services/tools/write-intent.ts': '// touched\n' },
        changelog: '独立性：D2\n',
        d2: D2_OK('write-intent.ts').replace('分数：84.35。', '分数：待补。'),
      },
    ]);
    const r = run([`--root=${dir}`]);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('蓝军');
    expect(r.stdout).toContain('缺');
  });

  it('负例 1：触及权限面但缺 D2 记录 → FAIL（D0s 也不行）', () => {
    const dir = fixtureRepo([
      {
        version: '0.1.0',
        files: { 'server/src/services/tools/write-intent.ts': '// touched\n' },
        changelog: '独立性：D0s（只改了纯函数注释，没有行为变化，也没跑红队）\n',
      },
    ]);
    const r = run([`--root=${dir}`]);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/触及权限面|权限面轮/);
    expect(r.stdout).toContain('D0s');
  });

  it('负例 2：D2 记录漏列本轮权限面文件 → FAIL（"写了"不等于"写对"）', () => {
    const dir = fixtureRepo([
      {
        version: '0.1.0',
        files: { 'server/src/services/tools/write-intent.ts': '// touched\n' },
        changelog: '独立性：D2\n',
        d2: D2_OK('executor.service.ts'),
      },
    ]);
    const r = run([`--root=${dir}`]);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('权限面清单');
    expect(r.stdout).toContain('write-intent.ts');
  });

  it('负例 3：普通修复轮未写独立性声明 → FAIL；写清理由的 D0s → PASS', () => {
    const bad = fixtureRepo([
      { version: '0.1.0', files: { 'docs/notes.md': 'x\n' }, changelog: '只改文档。\n' },
    ]);
    const r1 = run([`--root=${bad}`]);
    expect(r1.status).toBe(1);
    expect(r1.stdout).toContain('缺「独立性：」声明');

    const good = fixtureRepo([
      {
        version: '0.1.0',
        files: { 'docs/notes.md': 'x\n' },
        changelog: '独立性：D0s（纯文档改动，无代码路径、无权限面，无需独立审查）\n',
      },
    ]);
    const r2 = run([`--root=${good}`]);
    expect(r2.status, r2.stdout + r2.stderr).toBe(0);
    expect(r2.stdout).toContain('PASS');
  });

  it('入口与接线：npm script 存在、CI static job 真的调用、D2 约定目录有 README', () => {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    expect(pkg.scripts['check:review-independence']).toBe('node scripts/check-review-independence.mjs');
    const ci = readFileSync(path.join(repoRoot, '.github', 'workflows', 'ci.yml'), 'utf8');
    expect(ci).toContain('check:review-independence');
    const readme = readFileSync(path.join(repoRoot, 'docs/review/d2/README.md'), 'utf8');
    expect(readme).toContain('红队身份');
    expect(readme).toContain('蓝军');
  });
});
