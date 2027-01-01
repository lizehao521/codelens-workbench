/**
 * check:doc-figures（W4 · v2.86.6）· 红例夹具 + 仓库现状断言。
 *
 * 为什么必须有这层测试：闸自己的红例如果只靠"手工跑过一次"，
 * 下一次有人改判据时没人知道红例还红不红（R9 诊断反复出现的"判据空转"）。
 * 本文件用**临时仓**构造三种违规，钉住"改了就该红"。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const script = path.join(repoRoot, 'scripts', 'check-doc-figures.mjs');

/** 跑闸：cwd 下若有本闸副本则跑副本（ROOT 由脚本自身位置派生，跑副本才读得到夹具）。 */
const run = (cwd: string) => {
  const local = path.join(cwd, 'scripts', 'check-doc-figures.mjs');
  const target = existsSync(local) ? local : script;
  return spawnSync(process.execPath, [target], { cwd, encoding: 'utf8', timeout: 60_000 });
};

/** 在临时目录搭一个最小仓：有 gate-root 依赖 + 可控的 tool.ts / README / CHANGELOG / tag。 */
function fixture(opts: {
  modes: string;
  cnDoc: string;
  enDoc?: string;
  changelog: string;
  tags?: string[];
  exempt?: { version: string; reason: string; expiry: string }[];
}) {
  const dir = mkdtempSync(join(os.tmpdir(), 'doc-figures-'));
  mkdirSync(path.join(dir, 'scripts', 'lib'), { recursive: true });
  mkdirSync(path.join(dir, 'server', 'src', 'types'), { recursive: true });
  mkdirSync(path.join(dir, 'docs', 'agent'), { recursive: true });
  writeFileSync(
    path.join(dir, 'scripts', 'lib', 'gate-root.mjs'),
    "import { dirname, resolve } from 'node:path';\nimport { fileURLToPath } from 'node:url';\nexport const rootFromHere = (url, up = 1) => resolve(dirname(fileURLToPath(url)), ...Array(up).fill('..'));\n",
  );
  writeFileSync(
    path.join(dir, 'server', 'src', 'types', 'tool.ts'),
    `export type ToolApprovalMode = ${opts.modes};\n`,
  );
  writeFileSync(path.join(dir, 'README.md'), opts.cnDoc);
  writeFileSync(path.join(dir, 'README.en.md'), opts.enDoc ?? 'no approval claim here\n');
  writeFileSync(path.join(dir, 'CHANGELOG.md'), opts.changelog);
  writeFileSync(
    path.join(dir, 'docs', 'agent', 'changelog-untagged.json'),
    JSON.stringify({ untagged: opts.exempt ?? [] }),
  );
  // 闸的 ROOT 由"脚本自身所在位置"派生（gate-root），所以必须把脚本**拷进**临时仓，
  // 否则它读的是真仓、永远 PASS（第一版夹具就踩了这个坑）。
  copyFileSync(script, path.join(dir, 'scripts', 'check-doc-figures.mjs'));
  // F2 会 fork assert-env-docs；临时仓里没有它 → F2 必然 FAIL，红例判定只看 F1/F3 行。
  spawnSync('git', ['init', '-q'], { cwd: dir });
  spawnSync('git', ['add', '-A'], { cwd: dir });
  spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init'], { cwd: dir });
  for (const t of opts.tags ?? []) spawnSync('git', ['tag', t], { cwd: dir });
  return dir;
}

const FOUR = "'none' | 'soft' | 'hard' | 'two_step'";

describe('check:doc-figures · F1 审批档数', () => {
  it('档数写错（三档 vs 代码四档）→ FAIL 且点名档数', () => {
    const dir = fixture({
      modes: FOUR,
      cnDoc: '# x\n\n- **三档审批（soft/hard/two_step）**：说明\n',
      changelog: '## [1.0.0] - 2026-01-01\n',
      tags: ['v1.0.0'],
    });
    try {
      const r = run(dir);
      expect(r.status).toBe(1);
      expect(r.stdout).toContain('[FAIL] F1');
      expect(r.stdout).toMatch(/写 三 档（3），代码 4 档|写 .*（3），代码 4 档/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('档数对但括号枚举少一项 → FAIL（防"数字对、内容错"）', () => {
    const dir = fixture({
      modes: FOUR,
      cnDoc: '# x\n\n- **四档审批（soft/hard/two_step/none2）**：说明\n',
      changelog: '## [1.0.0] - 2026-01-01\n',
      tags: ['v1.0.0'],
    });
    try {
      const r = run(dir);
      expect(r.status).toBe(1);
      expect(r.stdout).toContain('[FAIL] F1');
      expect(r.stdout).toMatch(/枚举/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('四档且枚举逐字一致 → F1 PASS', () => {
    const dir = fixture({
      modes: FOUR,
      cnDoc: '# x\n\n- **四档审批（none/soft/hard/two_step）**：说明\n',
      enDoc: '- **Four-tier approval**: none / soft / hard / two_step, signed\n',
      changelog: '## [1.0.0] - 2026-01-01\n',
      tags: ['v1.0.0'],
    });
    try {
      const r = run(dir);
      expect(r.stdout).toContain('[PASS] F1');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('check:doc-figures · F3 CHANGELOG ↔ tag', () => {
  it('有段无 tag 且未登记 → FAIL 并点名版本', () => {
    const dir = fixture({
      modes: FOUR,
      cnDoc: '四档审批（none/soft/hard/two_step）\n',
      changelog: '## [1.0.0] - 2026-01-01\n\n## [0.9.0] - 2025-12-01\n',
      tags: ['v1.0.0'],
    });
    try {
      const r = run(dir);
      expect(r.status).toBe(1);
      expect(r.stdout).toContain('[FAIL] F3');
      expect(r.stdout).toContain('0.9.0 有段无 tag 且未登记');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('已登记豁免 → F3 PASS（但必须带原因/到期由台账格式保证）', () => {
    const dir = fixture({
      modes: FOUR,
      cnDoc: '四档审批（none/soft/hard/two_step）\n',
      changelog: '## [1.0.0] - 2026-01-01\n\n## [0.9.0] - 2025-12-01\n',
      tags: ['v1.0.0'],
      exempt: [{ version: '0.9.0', reason: '早于 tag 纪律', expiry: '2027-01-24' }],
    });
    try {
      const r = run(dir);
      expect(r.stdout).toContain('[PASS] F3');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('已打 tag 却仍留在豁免清单 → FAIL（豁免清单不能变永久挡箭牌）', () => {
    const dir = fixture({
      modes: FOUR,
      cnDoc: '四档审批（none/soft/hard/two_step）\n',
      changelog: '## [1.0.0] - 2026-01-01\n',
      tags: ['v1.0.0'],
      exempt: [{ version: '1.0.0', reason: '过期豁免', expiry: '2027-01-24' }],
    });
    try {
      const r = run(dir);
      expect(r.status).toBe(1);
      expect(r.stdout).toContain('[FAIL] F3');
      expect(r.stdout).toContain('已打 tag 但仍留在豁免清单');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('check:doc-figures · 仓库现状', () => {
  it('真仓 4/4 PASS（F1/F2/F3/F4 全绿，且读数非平凡）', () => {
    const r = run(repoRoot);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain('PASS：4/4 项通过');
    expect(r.stdout).not.toContain('[FAIL]');
    // 反假绿：F3 必须真的读到段与 tag（不是 0 段 0 tag 的平凡通过）
    expect(r.stdout).toMatch(/段 \d+ \/ tag \d+/);
    // C 阶段（N-C4 延伸）：F4 必须真的读到 expiry 并给出最近到期日
    expect(r.stdout).toMatch(/\[PASS\] F4 .*最近到期日 \d{4}-\d{2}-\d{2}/);
  }, 90_000);
});
