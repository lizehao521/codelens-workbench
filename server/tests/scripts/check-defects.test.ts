/**
 * 缺陷 / 证伪台账闸判据（R8-C2 · v2.86.0）
 *
 * 诊断（本轮实测）：
 *   `grep -rn refutation docs/review/*.md CAPABILITY-LEDGER.md` = **0 命中** —— 缺陷与证伪
 *   只活在仓库外的评审目录与未跟踪的 `.self-upgrade/*.jsonl` 里，仓库内没有任何"到期必须复核"的载体。
 *   于是 v4 §8 的「登记即承诺」在缺陷面上是空的：A-1 / B-3 / rsi-contract C6-C8 这类残差
 *   写进了 CHANGELOG 散文，却没有任何机器会在 2027-01-24 那天把它们翻出来。
 *
 * 本判据钉住 D1–D10 十项（结构 / 主键 / 枚举 / 条款登记 / 到期与语义 / 修必修得实 / 证伪口径 / 反假绿 / 条款镜像 / 分摊闸）。
 * 并用夹具证明：到期未复核 → exit 1；fixed 缺 fixed_in+evidence → exit 1；id 重复 → exit 1；
 * fixed_in 指向不存在的 tag → exit 1；合规台账 → exit 0。
 */
import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const script = path.join(repoRoot, 'scripts', 'check-defects.mjs');

const run = (args: string[], cwd = repoRoot) =>
  spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', timeout: 60_000 });

const CLAUSES = {
  clauses: [
    { clause_id: 'SK-§9', text: '多执行者写隔离' },
    { clause_id: 'SK-§8', text: '11 步流程与四道闸门' },
    { clause_id: 'SOP-§3', text: '缺陷五类与严重度' },
  ],
};

const row = (over: Record<string, unknown> = {}) => ({
  id: 'R1-C1',
  clause_id: 'SK-§9',
  type: '空转',
  location: 'server/src/x.ts:1',
  status: 'fixed',
  fixed_in: 'v0.1.0',
  refutation: null,
  recheck_date: null,
  deferred_since: null,
  evidence: 'docs/review/d2/v0.1.0.md §4',
  ...over,
});

/** 造夹具：可选 git 仓库（带一个真 tag）承载 fixed_in 的存在性判定。 */
function fixture(rows: Array<Record<string, unknown>>, opts: { git?: boolean } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'defects-'));
  mkdirSync(path.join(dir, 'docs', 'review'), { recursive: true });
  writeFileSync(path.join(dir, 'docs', 'review', 'defects-clauses.json'), JSON.stringify(CLAUSES));
  writeFileSync(
    path.join(dir, 'docs', 'review', 'defects.jsonl'),
    rows.map((r) => JSON.stringify(r)).join('\n') + '\n',
  );
  if (opts.git) {
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: 'fixture',
      GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
      GIT_COMMITTER_NAME: 'fixture',
      GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_SYSTEM: '/dev/null',
    };
    const git = (a: string[]) => execFileSync('git', a, { cwd: dir, encoding: 'utf8', env });
    git(['init', '-q', '-b', 'main']);
    writeFileSync(path.join(dir, 'base.txt'), 'x\n');
    git(['add', '.']);
    git(['commit', '-q', '-m', 'base']);
    git(['tag', 'v0.1.0']);
  }
  return dir;
}

describe('check:defects · 缺陷与证伪台账', () => {
  // W-1（v2.86.1）：台账从 21 条扩到 **43 条**（R9 诊断追加 22 条：R9-RA-C1…C8 / R9-RB-C1…C14）。
  // 2026-12-26：再追加 R9-RC-C1（.self-upgrade 运行态被跟踪导致误提交）→ 44 条。
  // 2026-12-26（R12-4 · v2.88.0）：服务层 5 条 gap 真收口记 fixed（R12-B-C11…C15），
  //   + 10 条 deferred（C3 ②-1 / C4 ③-K3 半落 / C5 ③-K5 退回 / C6 ③-K7 / C7 ②-6 / C8 ③-K1 / C9 ③-N2 / C10 ⑤-1 / C1 G4 / C2 G5）→ **59 条**。
  // 这里是**精确计数**而非下限：数量变化必须与本文件同步改，避免"悄悄多/少几条"也能过。
  // 2026-12-26（R13 复评 · v2.88.2）：主裁决关 R13-M-C5（fixed）+ 新增 R13-M-C6（e2e deferred）/
  //   C7（期望值事实更新 fixed）/ C8（占位词表→结构式 + F7 变异反证 fixed）→ 67 条（fixed 34 / deferred 33）。
  // 2026-12-26（R14 · v2.88.3）：登记四项 R14-M-C1（agent 主循环拆分，挂起）/ C2（Minis 吞错）/
  //   C3（存量超限清单）/ C4（A5 降级无机器可读产物，D2 H14）→ **73 条**（fixed 34 / deferred 39 / open 0），
  //   并新增 D10 分摊闸。
  // 2026-12-26（R58 融合轮 · 远端 2cbf0f9）：把远端 4 条新 schema 缺陷全量转译并入
  //   （R68-C1/C2、R69-C1/C2，到期日重分摊到 01-25/26/27/28）；+5 条融合轮自身修掉的退化记 fixed
  //   （R58-M-C1…C5）→ **83 条**（fixed 39 / deferred 44 / open 0；C6 为 D6 可定位性增强 deferred）。
  // 2026-12-27（R58-e9 · v2.88.5）：八列迁移销账 R68-C2 + 红队复核四条 R58-M-C7…C10 → 87 条（fixed 44 / deferred 43）。
  // 2026-12-27（R58-e11 · v2.88.7）：C6 落地（deferred→fixed）+ 新增 C14/C15 → **92 条**（fixed 48 / deferred 44 / open 0）。
  it('仓库当前 PASS：92 条 / 0 条到期未改判 / 负债构成合规（D10）', () => {
    const r = run([]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(/PASS：\d+\/\d+ 项通过/);
    expect(r.stdout).toMatch(/D1[\s\S]*92 条/);
    // 不再断言"open 0"这种一眼就过的读法：断**负债构成**（R14 用户要求"宁断构成不断 0"）。
    expect(r.stdout).toMatch(/D5[\s\S]*0 条到期未复核（含二次延期）、0 条语义不合规/);
    expect(r.stdout).toMatch(/D10[\s\S]*分摊合规：负债 44 条落在 7 个到期日/);
    // attribution=human（2026-12-31）：到期 ≤30 天是日期敏感读数，不钉死单值，只断言区间（0 < n ≤ 44）。
    const dueSoon = /负债 = open\+deferred 共 44 条（其中到期 ≤30 天 (\d+) 条；/.exec(r.stdout);
    expect(dueSoon).not.toBeNull();
    expect(Number(dueSoon![1])).toBeGreaterThan(0);
    expect(Number(dueSoon![1])).toBeLessThanOrEqual(44);
    expect(r.stdout).not.toContain('[FAIL]');
  });

  // W5（v2.86.6）：22 条 R9 缺陷处置后分布变为 fixed 26 / deferred 17 / open 0。
  // 期望随**事实**更新（open 从 ≥18 改为 == 0 是收紧不是放宽：本轮目标就是把 R9 的 open 清空）。
  it('--json：ok=true、total=92、fixed≥48、负债构成自洽（deferred 与 refutation 计数一致）', () => {
    const r = run(['--json']);
    expect(r.status).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.ok).toBe(true);
    expect(out.total).toBe(92);
    expect(out.statusCount.fixed).toBeGreaterThanOrEqual(48);
    expect(out.statusCount.deferred).toBeGreaterThanOrEqual(44);
    // 负债构成的断言（而不是"open == 0"）：总负债 = open + deferred，且全部落在 ≥3 个到期日、单日 ≤8。
    expect(out.liability.total).toBe((out.statusCount.open ?? 0) + (out.statusCount.deferred ?? 0));
    expect(out.liability.distinctDates).toBeGreaterThanOrEqual(3);
    expect(out.liability.maxPerDate).toBeLessThanOrEqual(8);
    expect(out.liability.byDate.every((b: { count: number }) => b.count <= 8)).toBe(true);
    const jsonl = readFileSync(path.join(repoRoot, 'docs/review/defects.jsonl'), 'utf8').trim().split('\n');
    expect(jsonl.filter((l) => l.includes('"refutation"')).length).toBe(out.total);
    expect(jsonl.filter((l) => /"refutation":\s*"/.test(l)).length).toBe((out.statusCount.deferred ?? 0) + (out.statusCount.open ?? 0));
  });

  it('负例 1：到期未复核（recheck_date < today 且 status=deferred）→ FAIL', () => {
    const dir = fixture([
      row({
        id: 'K-01',
        status: 'deferred',
        fixed_in: null,
        refutation: '若出现真实越界用例即修；窗口 30 自然日',
        recheck_date: '2026-01-01',
        deferred_since: '2026-01-01',
        evidence: '无',
      }),
    ]);
    const r = run([`--root=${dir}`, '--today=2026-12-25']);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('到期未复核');
    expect(r.stdout).toContain('K-01');
  });

  it('负例 2：status=fixed 缺 fixed_in / evidence → FAIL（不许"说了修了"）', () => {
    const dir = fixture([
      row({ id: 'R1-C1', fixed_in: null }),
      row({ id: 'R1-C2', evidence: '' }),
    ], { git: true });
    const r = run([`--root=${dir}`]);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/fixed_in/);
    expect(r.stdout).toMatch(/evidence/);
  });

  it('负例 3：id 重复 / status 越档 / 条款未登记 / fixed_in 指向不存在的 tag → FAIL', () => {
    const dir = fixture([
      row({ id: 'R1-C1' }),
      row({ id: 'R1-C1' }),
      row({ id: 'R1-C2', status: '修好了' }),
      row({ id: 'R1-C3', clause_id: 'SK-§99' }),
      row({ id: 'R1-C4', fixed_in: 'v9.9.9' }),
    ], { git: true });
    const r = run([`--root=${dir}`]);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('id 重复');
    expect(r.stdout).toContain('status');
    expect(r.stdout).toContain('SK-§99');
    expect(r.stdout).toContain('v9.9.9');
  });

  it('负例 4：deferred 的 refutation 缺窗口口径 → FAIL；空台账 → FAIL（反假绿）', () => {
    const dir = fixture([
      row({
        id: 'K-02',
        status: 'deferred',
        fixed_in: null,
        refutation: '以后再看',
        recheck_date: '2099-01-01',
        deferred_since: '2026-12-25',
        evidence: '无',
      }),
    ]);
    const r = run([`--root=${dir}`, '--today=2026-12-25']);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('窗口');

    const empty = fixture([]);
    const r2 = run([`--root=${empty}`]);
    expect(r2.status).toBe(1);
    expect(r2.stdout).toContain('0 条');
  });

  it('入口与接线：npm script 存在、CI static job 真的调用', () => {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    expect(pkg.scripts['check:defects']).toBe('node scripts/check-defects.mjs');
    const ci = readFileSync(path.join(repoRoot, '.github', 'workflows', 'ci.yml'), 'utf8');
    expect(ci).toContain('check:defects');
  });
});
