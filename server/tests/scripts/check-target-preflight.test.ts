/**
 * target_preflight 机械闸判据（R141-C1 · 重新进化第二轮阶段① · attribution=human）。
 *
 * 为什么要有它：引擎 v1.7.1 已把 target_preflight（靶区归属 / 路径可达 / 到期日已到）
 * 写成必要否决项，但它只活在 SKILL.md 的文字纪律里，靠执行者自觉（上一轮 N-C1/C2/C3
 * 白跑 32 分钟）。本判据把三件事钉成可复算的红→绿：越界 FAIL（白名单例外）、
 * 路径不存在 FAIL（阻塞读数非静默跳过）、未到期 FAIL（--today 到期后转绿）、全过 PASS、
 * 同输入复算逐字节一致、零目标清单 UNEXEC（反假绿）、真实本轮工作根 PASS。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluatePreflight, validateManifest } from '../../../scripts/lib/target-preflight.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const script = path.join(repoRoot, 'scripts', 'check-target-preflight.mjs');

interface Fixture {
  dir: string;
  workspace: string;
  manifestPath: string;
  cleanup: () => void;
}

function makeFixture(manifest: Record<string, unknown>, files: string[] = ['src/a.ts', 'src/b.ts']): Fixture {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'target-preflight-'));
  const workspace = path.join(dir, 'workspace');
  mkdirSync(workspace, { recursive: true });
  for (const rel of files) {
    const abs = path.join(workspace, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, `// fixture ${rel}\n`, 'utf8');
  }
  mkdirSync(path.join(dir, 'outside'), { recursive: true });
  writeFileSync(path.join(dir, 'outside', 'other.txt'), 'outside\n', 'utf8');
  const manifestPath = path.join(dir, 'manifest.json');
  writeFileSync(manifestPath, JSON.stringify({ work_root: 'workspace', ...manifest }, null, 2), 'utf8');
  return { dir, workspace, manifestPath, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function run(manifestPath: string, args: string[] = ['--today=2027-01-01']) {
  return spawnSync(process.execPath, [script, `--manifest=${manifestPath}`, ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 60_000,
  });
}

describe('target-preflight · 负向三类 + 白名单/边界', () => {
  it('越界靶区 FAIL：工作根外且不在授权白名单 → outside_work_root', () => {
    const f = makeFixture({ targets: ['src/a.ts', '../outside/other.txt'] });
    try {
      const r = run(f.manifestPath);
      expect(r.status, r.stdout + r.stderr).toBe(1);
      expect(r.stdout).toContain('[FAIL] target-preflight');
      expect(r.stdout).toContain('outside_work_root');
      expect(r.stdout).toContain('../outside/other.txt');
    } finally {
      f.cleanup();
    }
  });

  it('显式列入 authorized_dirs 的工作根外靶区放行（白名单不是一刀切）', () => {
    const f = makeFixture({ targets: ['src/a.ts', '../outside/other.txt'], authorized_dirs: ['outside'] });
    try {
      const r = run(f.manifestPath);
      expect(r.status, r.stdout + r.stderr).toBe(0);
      expect(r.stdout).toContain('[PASS] target-preflight');
    } finally {
      f.cleanup();
    }
  });

  it('路径不存在 FAIL：给出阻塞读数 target_missing，而非静默跳过', () => {
    const f = makeFixture({ targets: ['src/a.ts', 'src/missing.ts'] });
    try {
      const r = run(f.manifestPath);
      expect(r.status, r.stdout + r.stderr).toBe(1);
      expect(r.stdout).toContain('target_missing');
      expect(r.stdout).toContain('src/missing.ts');
    } finally {
      f.cleanup();
    }
  });

  it('工作根不存在 FAIL：root_missing', () => {
    const f = makeFixture({ work_root: 'no-such-workspace', targets: ['src/a.ts'] });
    try {
      const r = run(f.manifestPath);
      expect(r.status, r.stdout + r.stderr).toBe(1);
      expect(r.stdout).toContain('root_missing');
    } finally {
      f.cleanup();
    }
  });

  it('未到期 FAIL：evidence_date > today → not_yet_due；--today 到期后转 PASS', () => {
    const f = makeFixture({ targets: ['src/a.ts'], evidence_date: '2027-02-01' });
    try {
      const early = run(f.manifestPath, ['--today=2027-01-01']);
      expect(early.status, early.stdout + early.stderr).toBe(1);
      expect(early.stdout).toContain('not_yet_due');
      expect(early.stdout).toContain('evidence_date=2027-02-01');
      const due = run(f.manifestPath, ['--today=2027-02-01']);
      expect(due.status, due.stdout + due.stderr).toBe(0);
      expect(due.stdout).toContain('[PASS] target-preflight');
    } finally {
      f.cleanup();
    }
  });
});

describe('target-preflight · 正向 / 复算 / 反假绿', () => {
  it('全部通过 PASS：--json 四项检查齐全、verdict=PASS、failures 为空', () => {
    const f = makeFixture({ targets: ['src/a.ts', 'src/b.ts', 'src'], evidence_date: '2027-01-01' });
    try {
      const r = run(f.manifestPath, ['--today=2027-01-01', '--json']);
      expect(r.status, r.stdout + r.stderr).toBe(0);
      const report = JSON.parse(r.stdout);
      expect(report.verdict).toBe('PASS');
      expect(report.checks.map((c: { id: string }) => c.id)).toEqual(['ownership', 'reachability', 'due_date', 'remote']);
      expect(report.checks.every((c: { status: string }) => c.status !== 'FAIL')).toBe(true);
      expect(report.failures).toEqual([]);
    } finally {
      f.cleanup();
    }
  });

  it('同输入复算逐字节一致（JSON 与文本均稳定，无时间戳/随机数）', () => {
    const f = makeFixture({ targets: ['src/a.ts', '../outside/other.txt'], evidence_date: '2027-02-01' });
    try {
      const args = ['--today=2027-01-01', '--json'];
      const j1 = run(f.manifestPath, args);
      const j2 = run(f.manifestPath, args);
      expect(j1.status).toBe(1);
      expect(j1.stdout).toBe(j2.stdout);
      const t1 = run(f.manifestPath, ['--today=2027-01-01']);
      const t2 = run(f.manifestPath, ['--today=2027-01-01']);
      expect(t1.status).toBe(1);
      expect(t1.stdout).toBe(t2.stdout);
    } finally {
      f.cleanup();
    }
  });

  it('零目标清单 UNEXEC（退出码 2）：空 targets 不得冒充 PASS', () => {
    const f = makeFixture({ targets: [] });
    try {
      const r = run(f.manifestPath);
      expect(r.status, r.stdout + r.stderr).toBe(2);
      expect(r.stderr).toContain('[UNEXEC]');
      expect(r.stdout).not.toContain('[PASS]');
    } finally {
      f.cleanup();
    }
  });

  it('真实本轮工作根实查 PASS（默认清单 docs/review/target-preflight.json）', () => {
    const r = spawnSync(process.execPath, [script, '--today=2027-01-01'], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain('[PASS] target-preflight');
  });
});

describe('target-preflight · 远端可达要求（纯函数注入，不联网）', () => {
  it('remote.required=true 且探测失败 → remote FAIL（remote_unreachable）', () => {
    const v = validateManifest({
      work_root: '.',
      targets: ['a.ts'],
      remote: { url: 'https://example.invalid/x', required: true },
    });
    expect(v.ok).toBe(true);
    const report = evaluatePreflight({
      manifest: v.manifest,
      manifestDir: os.tmpdir(),
      today: '2027-01-01',
      probe: () => ({ exists: true, isDir: false, readable: true, writable: true }),
      remoteResult: { status: 'FAIL', reason: 'remote_unreachable', summary: 'HEAD https://example.invalid/x → HTTP 502' },
    });
    expect(report.verdict).toBe('FAIL');
    expect(report.failures).toContainEqual({
      check: 'remote',
      reason: 'remote_unreachable',
      subject: 'https://example.invalid/x',
      detail: 'HEAD https://example.invalid/x → HTTP 502',
    });
  });
});
