/**
 * 轮 54 · R54-C1 判据：评审偏好回放（对标差距 2 · Learnings 跨轮偏好记忆）。
 *
 * 差距：CodeLens 已收口的评审口径（gate 口径 / 数值口径 / 判据纪律 / 写范围）
 * 只活在 `CAPABILITY-LEDGER.md §6` 与 `docs/review/round*.md` 的散文里 —— 每轮
 * 诊断要重读大段文本才知道「这条口径踩过什么」；`policy.lessons` 是 judge 验证
 * 过的 agent 行为经验（`lesson-budget.ts`），不承载评审偏好；全仓 grep
 * `preference` = 0。缺「机器可读 + 按改动文件回放」的机制。
 *
 * 本轮判据钉死：
 *   1) glob 语义：`**` 跨目录 / `*` 只在本段 / `.` 按字面量（防误命中）；
 *   2) 回放纯函数：按改动文件命中 / 去重 / hits 可追溯 / topic 过滤 / 无命中 → []；
 *   3) 注册表自检：实仓注册表合格（四主题齐 / id 唯一 / source 存在），坏条目必须红；
 *   4) CLI 入口：`--check` 退出 0；`--files=… --json` 真跑本仓注册表命中 token 与 review 口径；
 *   5) 接线：根 package.json 注册 preferences:replay / preferences:check。
 *
 * 边界：偏好回放只做提示，不参与 gate（不进 cross-review 的阻断口径；不得当豁免清单）。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const script = path.join(repoRoot, 'scripts', 'governance', 'replay-preferences.mjs');
const registerFile = path.join(repoRoot, 'scripts', 'governance', 'review-preferences.json');

type Pref = { id: string; topic: string; scope: string[]; preference: string; source: string; since?: string };
type Register = { preferences: Pref[] };
type Matched = Pref & { hits: string[] };
type ReplayMod = {
  globToRegExp: (glob: string) => RegExp;
  normalizePath: (file: string) => string;
  replayPreferences: (
    register: Register,
    files: string[],
    opts?: { topic?: string },
  ) => { files: string[]; total: number; matched: Matched[] };
  validateRegister: (register: unknown, opts?: { root?: string }) => { ok: boolean; problems: string[] };
};

const load = async (): Promise<ReplayMod> => (await import(pathToFileURL(script).href)) as ReplayMod;

const synthetic: Register = {
  preferences: [
    { id: 'p-token', topic: 'token', scope: ['server/src/services/agent/run-*.ts'], preference: 'token 口径', source: 'CAPABILITY-LEDGER.md' },
    { id: 'p-review', topic: 'review', scope: ['scripts/review/*.mjs'], preference: 'review 口径', source: 'CAPABILITY-LEDGER.md' },
    { id: 'p-scope', topic: 'scope', scope: ['server/src/**', 'scripts/**'], preference: 'scope 口径', source: 'CAPABILITY-LEDGER.md' },
  ],
};

describe('R54-C1 · 评审偏好回放（纯函数）', () => {
  it('glob 语义：** 跨目录 / * 只在本段 / . 按字面量', async () => {
    const { globToRegExp } = await load();
    expect(globToRegExp('server/src/**').test('server/src/a/b.ts')).toBe(true);
    expect(globToRegExp('server/src/services/agent/run-*.ts').test('server/src/services/agent/run-state-report.ts')).toBe(true);
    expect(globToRegExp('server/src/services/agent/run-*.ts').test('server/src/services/agent/sub/run-x.ts')).toBe(false);
    expect(globToRegExp('a.b.ts').test('axb.ts')).toBe(false);
    expect(globToRegExp('scripts/review/*.mjs').test('scripts/review/cross-review.mjs')).toBe(true);
  });

  it('回放：按改动文件命中 / hits 可追溯 / 去重 / 无命中 → []', async () => {
    const { replayPreferences, normalizePath } = await load();
    expect(normalizePath('./server/src/a.ts')).toBe('server/src/a.ts');
    expect(normalizePath('scripts\\review\\cross-review.mjs')).toBe('scripts/review/cross-review.mjs');

    const r = replayPreferences(synthetic, [
      './server/src/services/agent/run-state-report.ts',
      'scripts/review/cross-review.mjs',
      'scripts/review/lib/merge-findings.mjs',
    ]);
    expect(r.matched.map((m) => m.id)).toEqual(['p-token', 'p-review', 'p-scope']);
    // p-scope 同一条命中两个文件 → 只出现一次，hits 列全（可追溯）。
    expect(r.matched[2]!.hits).toEqual([
      'server/src/services/agent/run-state-report.ts',
      'scripts/review/cross-review.mjs',
      'scripts/review/lib/merge-findings.mjs',
    ]);
    expect(replayPreferences(synthetic, ['README.md']).matched).toEqual([]);
    expect(replayPreferences(synthetic, []).matched).toEqual([]);
  });

  it('topic 过滤只留该主题的命中', async () => {
    const { replayPreferences } = await load();
    const only = replayPreferences(
      synthetic,
      ['server/src/services/agent/run-state-report.ts', 'scripts/review/cross-review.mjs'],
      { topic: 'review' },
    );
    expect(only.matched.map((m) => m.id)).toEqual(['p-review']);
  });
});

describe('R54-C1 · 注册表自检（--check 口径）', () => {
  it('实仓注册表合格：四主题齐 / id 唯一 / source 全部存在', async () => {
    const { validateRegister } = await load();
    const register = JSON.parse(readFileSync(registerFile, 'utf8')) as Register;
    const r = validateRegister(register);
    expect(r.problems).toEqual([]);
    expect(r.ok).toBe(true);
    expect(register.preferences.length).toBeGreaterThanOrEqual(10);
    const topics = [...new Set(register.preferences.map((p) => p.topic))].sort();
    expect(topics).toEqual(['criteria', 'review', 'scope', 'token']);
    expect(new Set(register.preferences.map((p) => p.id)).size).toBe(register.preferences.length);
  });

  it('坏条目必须红：未知 topic / 空 scope / preference 太短 / id 重复 / source 不存在', async () => {
    const { validateRegister } = await load();
    const bad = validateRegister(
      {
        preferences: [
          { id: 'bad-a', topic: 'nope', scope: [], preference: '短', source: 'not/exist.md' },
          { id: 'bad-a', topic: 'token', scope: ['x/**'], preference: '这是一条足够长的偏好说明文案', source: 'not/exist.md' },
        ],
      },
      { root: repoRoot },
    );
    expect(bad.ok).toBe(false);
    expect(bad.problems.length).toBeGreaterThanOrEqual(4);
  });
});

describe('R54-C1 · CLI 入口与接线（e2e 真跑本仓注册表）', () => {
  it('--check 退出 0 且打印 [OK]', () => {
    const r = spawnSync(process.execPath, [script, '--check'], { cwd: repoRoot, encoding: 'utf8', timeout: 30_000 });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('[OK]');
  });

  it('--files=… --json：真跑本仓 → 命中 token 与 review 口径（只提示，不改 gate）', () => {
    const r = spawnSync(
      process.execPath,
      [
        script,
        '--files=server/src/services/agent/run-state-report.ts,scripts/review/cross-review.mjs',
        '--json',
      ],
      { cwd: repoRoot, encoding: 'utf8', timeout: 30_000 },
    );
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout) as { matched: Array<{ id: string }> };
    const ids = out.matched.map((m) => m.id);
    expect(ids).toContain('token-budget-record-whitelist');
    expect(ids).toContain('review-merge-layer-display-only');
  });

  it('接线：根 package.json 注册 preferences:replay / preferences:check', () => {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>;
    };
    expect(pkg.scripts?.['preferences:replay']).toContain('scripts/governance/replay-preferences.mjs');
    expect(pkg.scripts?.['preferences:check']).toContain('--check');
  });
});
