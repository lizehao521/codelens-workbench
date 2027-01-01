/**
 * check:doc-figures · F4 豁免到期（C 阶段 · N-C4 延伸）· 红例常驻（attribution=human）。
 *
 * 为什么单开一个文件：check-doc-figures.test.ts 已 183 行，行数棘轮只许缩小；F4 的新夹具
 * 独立成文件，既有 F1/F3 夹具零改动。判据（changelog-untagged.json 的 expiry）：
 *   ① expiry ≤ today（到期当天即失效）→ FAIL 并点名版本
 *   ② 缺 expiry / 非法日期           → FAIL（豁免不能无期限）
 *   ③ 全部未到期                      → PASS 并记录最近到期日
 * 全部真跑脚本（spawnSync），`--today=` 钉死日期，不看源码文本。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const script = path.join(repoRoot, 'scripts', 'check-doc-figures.mjs');
const FOUR = "'none' | 'soft' | 'hard' | 'two_step'";

/** 1.0.0 已打 tag；0.9.0 / 0.8.0 有段无 tag，须在 exemptions 里登记。 */
const CHANGELOG = '## [1.0.0] - 2026-01-01\n\n## [0.9.0] - 2025-12-01\n\n## [0.8.0] - 2025-11-01\n';

function fixture(exempt: Array<Record<string, unknown>>) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'doc-fig-expiry-'));
  mkdirSync(path.join(dir, 'scripts', 'lib'), { recursive: true });
  mkdirSync(path.join(dir, 'server', 'src', 'types'), { recursive: true });
  mkdirSync(path.join(dir, 'docs', 'agent'), { recursive: true });
  writeFileSync(
    path.join(dir, 'scripts', 'lib', 'gate-root.mjs'),
    "import { dirname, resolve } from 'node:path';\nimport { fileURLToPath } from 'node:url';\nexport const rootFromHere = (url, up = 1) => resolve(dirname(fileURLToPath(url)), ...Array(up).fill('..'));\n",
  );
  writeFileSync(path.join(dir, 'server', 'src', 'types', 'tool.ts'), `export type ToolApprovalMode = ${FOUR};\n`);
  writeFileSync(path.join(dir, 'README.md'), '- **四档审批（none/soft/hard/two_step）**：说明\n');
  writeFileSync(path.join(dir, 'README.en.md'), '- **Four-tier approval**: none / soft / hard / two_step, signed\n');
  writeFileSync(path.join(dir, 'CHANGELOG.md'), CHANGELOG);
  writeFileSync(path.join(dir, 'docs', 'agent', 'changelog-untagged.json'), JSON.stringify({ untagged: exempt }));
  copyFileSync(script, path.join(dir, 'scripts', 'check-doc-figures.mjs'));
  spawnSync('git', ['init', '-q'], { cwd: dir });
  spawnSync('git', ['add', '-A'], { cwd: dir });
  spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init'], { cwd: dir });
  spawnSync('git', ['tag', 'v1.0.0'], { cwd: dir });
  return dir;
}

const run = (cwd: string, today: string) =>
  spawnSync(process.execPath, [path.join(cwd, 'scripts', 'check-doc-figures.mjs'), `--today=${today}`], {
    cwd,
    encoding: 'utf8',
    timeout: 60_000,
  });

describe('check:doc-figures · F4 豁免到期', () => {
  it('expiry < today → FAIL 且点名版本', () => {
    const dir = fixture([{ version: '0.9.0', reason: '早于 tag 纪律', expiry: '2027-01-24' }]);
    try {
      const r = run(dir, '2027-01-25');
      expect(r.stdout).toContain('[FAIL] F4');
      expect(r.stdout).toMatch(/0\.9\.0.*过期/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('expiry == today（到期当天即失效）→ FAIL', () => {
    const dir = fixture([{ version: '0.9.0', reason: '早于 tag 纪律', expiry: '2027-01-24' }]);
    try {
      const r = run(dir, '2027-01-24');
      expect(r.stdout).toContain('[FAIL] F4');
      expect(r.stdout).toMatch(/0\.9\.0.*过期/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('全部未到期 → PASS 并记录最近到期日', () => {
    const dir = fixture([
      { version: '0.9.0', reason: '早于 tag 纪律', expiry: '2027-03-15' },
      { version: '0.8.0', reason: '同上', expiry: '2027-01-24' },
    ]);
    try {
      const r = run(dir, '2027-01-01');
      expect(r.stdout).toContain('[PASS] F4');
      expect(r.stdout).not.toContain('[FAIL] F4');
      expect(r.stdout).toContain('最近到期日 2027-01-24');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('缺 expiry → FAIL（豁免不能无期限）', () => {
    const dir = fixture([{ version: '0.9.0', reason: '早于 tag 纪律' }]);
    try {
      const r = run(dir, '2027-01-01');
      expect(r.stdout).toContain('[FAIL] F4');
      expect(r.stdout).toMatch(/0\.9\.0 缺合法 expiry/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('非法日期（非 YYYY-MM-DD）→ FAIL', () => {
    const dir = fixture([{ version: '0.9.0', reason: '早于 tag 纪律', expiry: '2027/01/24' }]);
    try {
      const r = run(dir, '2027-01-01');
      expect(r.stdout).toContain('[FAIL] F4');
      expect(r.stdout).toMatch(/0\.9\.0 缺合法 expiry/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
