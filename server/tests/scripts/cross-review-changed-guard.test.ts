/**
 * 轮 58 · R58-C6 判据：`--changed` 无 git diff → fail-closed（差距 15 同源 · 修复）。
 *
 * 诊断（实跑探针；临时 JSON 已清理，读数记轮 58 doc）：仓库无 `.git` →
 * `changedLinesFromGit()` 返回 null → **scan 退全量（mode=full · 664 文件）但 gate 仍走
 * changed 口径**（全部 P0/P1 被当「新增」→ regressions **194**，真 gate 是 91/16）——
 * 既不可用又会给出错读数，且**没有任何判据**拦它。
 *
 * 本轮判据钉死：
 *   1) `--changed` 且 diff 不可得 → exit 2（fail-closed，不再静默退全量）；
 *   2) 不写报告（--json 目标文件不产生）；
 *   3) 静态口径：源码必须有该拒绝分支 + 指引 `--files`。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const cliFile = path.join(repoRoot, 'scripts', 'review', 'cross-review.mjs');
const hasGit = existsSync(path.join(repoRoot, '.git'));

const runCli = (args: string[]) =>
  spawnSync(process.execPath, [cliFile, ...args], { cwd: repoRoot, encoding: 'utf8', timeout: 120_000 });

describe('R58-C6 · --changed 无 diff → fail-closed（不静默退全量）', () => {
  it.skipIf(hasGit)('无 .git：--changed → exit 2 + stderr 指明 --files，且不写报告', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'codelens-changed-'));
    const out = path.join(dir, 'report.json');
    const r = runCli(['--changed', '--quiet', '--json', out]);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('--changed');
    expect(r.stderr).toContain('--files');
    expect(existsSync(out)).toBe(false);
  }, 120_000);

  it.skipIf(hasGit)('无 .git：--changed --gate → exit 2（先被范围护栏拦下，不产出 194 假 regressions）', () => {
    const r = runCli(['--changed', '--gate', '--quiet']);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('--changed');
  }, 120_000);

  it('静态口径：源码含 fail-closed 分支（拒绝静默退全量）+ 指引 --files', () => {
    const src = readFileSync(cliFile, 'utf8');
    expect(src).toContain('if (ARGS.changed && !changedMap)');
    expect(src).toContain('拒绝静默退全量');
    expect(src).toContain('--files <a,b,...>');
  });
});
