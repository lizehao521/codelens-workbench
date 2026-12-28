/**
 * 基线重锚 · missing 处置判据（R120-C1）。
 *
 * 由来（轮 120 诊断 · 方向二「可验证性」）：
 *   `scripts/reanchor-baseline.mjs --apply` 在 baseline.protected 里存在
 *   「已被删除的受保护文件」条目时**直接抛错拒绝**（设计如此，自证里有断言：
 *   `missing 存在时未拒绝重锚`）。但工具只报不清理 —— missing 永远在，
 *   于是 `--apply` 永远不可达。实测 2026-12-27：drift 25 / missing 2 /
 *   added 320 → `--apply` 100% 抛错，重锚路径事实上封死。
 *
 *   `docs/agent/wiring-decisions.json` 对 `scripts/reanchor-baseline.mjs`
 *   的处置是 defer，理由写着「`--check` 当前 FAIL（基线 added 2，需人工重锚）；
 *   先重锚再考虑接 `gate-self-tests`」—— **「先重锚」这一步从来做不到**，
 *   因为 missing 阻塞。本判据把这条死路变成可观测的红/绿。
 *
 * 口径（三条，缺一不可）：
 *  1. 现扫 missing 时，`--check` 必须 exit 1 且**报出**missing（诚实报红，不静默）；
 *  2. `--apply` 遇到 missing 必须**拒绝**（不许悄悄把尺子删掉）；
 *  3. **解除阻塞的合法路径存在**：`--apply-drop-missing`（显式、带 --reason）
 *     可以把「已被删除的受保护文件」条目从 protected 里摘掉，且
 *     ① 必须带 --reason；② 只摘 missing，drift / added 照旧按 flag 决定；
 *     ③ 摘除写进审计行的 magnitude（missingDelta）；④ 不改 allowed/judge/allowedHashes。
 *
 * 反向探针：构造 missing 存在 → `--apply` 必红；构造 `--apply-drop-missing`
 * 之后 missing 归零、`--check` 转绿 → 证明本判据不是恒绿。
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

const run = (args, cwd = repoRoot) =>
  spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8', timeout: 120_000 });

/** 造一个临时夹具：一个受保护文件 + 一条「已删除文件」的基线条目。 */
function fixture() {
  const dir = mkdtempSync(path.join(tmpdir(), 'codelens-reanchor-missing-'));
  mkdirSync(path.join(dir, 'server', 'tests'), { recursive: true });
  writeFileSync(path.join(dir, 'server', 'tests', 'live.test.ts'), 'export const a = 1;\n', 'utf8');
  const baseline = {
    createdAt: '2026-01-01T00:00:00.000Z',
    allowed: ['src/x.ts'],
    judge: 'tests/live.test.ts',
    allowedHashes: { 'src/x.ts': 'deadbeef' },
    protected: {
      'tests/gone.test.ts': 'f'.repeat(64),
    },
    preexistingDirty: [],
  };
  const baselinePath = path.join(dir, '.self-upgrade', 'baseline.json');
  const auditPath = path.join(dir, '.self-upgrade', 'baseline-audit.jsonl');
  mkdirSync(path.dirname(baselinePath), { recursive: true });
  writeFileSync(baselinePath, JSON.stringify(baseline, null, 2), 'utf8');
  return { dir, baselinePath, auditPath, baseline };
}

const cleanup = (dir) => rmSync(dir, { recursive: true, force: true });

describe('R120-C1 · reanchor-baseline 的 missing 阻塞可解除', () => {
  it('missing 存在时 --check exit 1 且输出里点名 missing（诚实报红）', () => {
    const { dir } = fixture();
    try {
      const r = run(['--check', `--root=${dir}`]);
      expect(r.status, `stdout:${r.stdout}\nstderr:${r.stderr}`).toBe(1);
      expect(r.stdout).toContain('missing');
      expect(r.stdout).toContain('tests/gone.test.ts');
    } finally {
      cleanup(dir);
    }
  });

  it('missing 存在时 --apply 必须拒绝（不许悄悄把尺子删掉）', () => {
    const { dir } = fixture();
    try {
      const r = run(['--apply', '--reason=判据夹具', `--root=${dir}`]);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('拒绝自动重锚');
    } finally {
      cleanup(dir);
    }
  });

  it('--apply-drop-missing 解除阻塞：missing 条目摘除、审计记 missingDelta、allowed/judge 不动、随后 --check 转绿', () => {
    const { dir, baselinePath, auditPath } = fixture();
    try {
      const r = run(['--apply-drop-missing', '--reason=已废弃脚本裁撤', `--root=${dir}`]);
      expect(r.status, `stdout:${r.stdout}\nstderr:${r.stderr}`).toBe(0);

      const after = JSON.parse(readFileSync(baselinePath, 'utf8'));
      expect(after.protected['tests/gone.test.ts']).toBeUndefined();
      expect(after.allowed?.[0]).toBe('src/x.ts');
      expect(after.judge).toBe('tests/live.test.ts');
      expect(after.allowedHashes?.['src/x.ts']).toBe('deadbeef');

      const audit = JSON.parse(readFileSync(auditPath, 'utf8').trim().split('\n')[0]);
      expect(audit.magnitude?.missingDelta).toBe(1);

      const check = run(['--check', `--root=${dir}`]);
      expect(check.status, `stdout:${check.stdout}\nstderr:${check.stderr}`).toBe(0);
    } finally {
      cleanup(dir);
    }
  });

  it('--apply-drop-missing 不带 --reason 必须拒绝（重锚是改尺子，不许静默）', () => {
    const { dir } = fixture();
    try {
      const r = run(['--apply-drop-missing', `--root=${dir}`]);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('--reason');
    } finally {
      cleanup(dir);
    }
  });

  it('--apply-drop-missing 只摘 missing，不动 drift（drift 仍在时报错/保留）', () => {
    const { dir, baselinePath } = fixture();
    try {
      const b = JSON.parse(readFileSync(baselinePath, 'utf8'));
      b.protected['tests/live.test.ts'] = '0'.repeat(64); // 造成一条 drift
      writeFileSync(baselinePath, JSON.stringify(b, null, 2), 'utf8');

      const r = run(['--apply-drop-missing', '--reason=夹具', `--root=${dir}`]);
      expect(r.status, `stdout:${r.stdout}\nstderr:${r.stderr}`).toBe(0);

      const after = JSON.parse(readFileSync(baselinePath, 'utf8'));
      expect(after.protected['tests/gone.test.ts']).toBeUndefined();
      expect(after.protected['tests/live.test.ts']).toBe('0'.repeat(64)); // drift 未被动
    } finally {
      cleanup(dir);
    }
  });
});
