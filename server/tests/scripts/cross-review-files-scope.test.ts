/**
 * 轮 58 · R58-C5 判据：改动文件范围过滤（`cross-review.mjs --files` · 差距 15）。
 *
 * 差距（DeepSource 增量分析：只分析 diff 改动行 / 无改动行不上报）：CodeLens `cross-review`
 * 每轮全量跑（664 文件 / 1509 finding），**无 git 时 `--changed` 不可用**（R58-C6 修）——
 * 没有「只审本轮改动文件」的入口；本轮改动无法单独复核。
 *
 * 本轮判据钉死：
 *   1) `--files a,b` → mode='scoped' / filesScanned = 命中数 / scope{requested,matched,files} /
 *      projectLevel=false / findings 只落这几个文件；
 *   2) 未知路径（不在 SCAN_SCOPES 的文件表里）→ exit 2（不静默忽略）；
 *   3) `--files` + `--gate` / `--update-baseline` → exit 2 拒绝（门禁只认全量口径，防静默洗绿）；
 *   4) `--files` + `--changed` 互斥 → exit 2；
 *   5) 只读：不改 review-baseline.json（逐字节不变）；
 *   6) 接线：根 package.json 的 review:scoped。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const cliFile = path.join(repoRoot, 'scripts', 'review', 'cross-review.mjs');
const baselinePath = path.join(repoRoot, 'scripts', 'review', 'review-baseline.json');

const F1 = 'server/src/services/mcp/mcp-capabilities.ts';
const F2 = 'client/src/lib/device-store.ts';

type Report = {
  mode: string;
  filesScanned: number;
  projectLevel: boolean;
  scope: { requested: number; matched: number; files: string[] } | null;
  findings: Array<{ file: string; rule: string }>;
  summary: { total: number };
};

const runCli = (args: string[]) =>
  spawnSync(process.execPath, [cliFile, ...args], { cwd: repoRoot, encoding: 'utf8', timeout: 120_000 });

const scan = (files: string[]) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'codelens-scope-'));
  const out = path.join(dir, 'report.json');
  try {
    const r = runCli(['--quiet', '--json', out, '--files', files.join(',')]);
    if (r.status !== 0) return { status: r.status, stderr: r.stderr };
    return { status: r.status, report: JSON.parse(readFileSync(out, 'utf8')) as Report };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

describe('R58-C5 · --files 范围过滤（scoped 模式）', () => {
  it('两个改动文件 → mode=scoped / filesScanned=2 / scope 三字段 / findings 只在范围内', () => {
    const r = scan([F1, F2]);
    expect(r.status, r.stderr).toBe(0);
    const rep = r.report as Report;
    expect(rep.mode).toBe('scoped');
    expect(rep.filesScanned).toBe(2);
    expect(rep.projectLevel).toBe(false);
    expect(rep.scope).toEqual({ requested: 2, matched: 2, files: [F1, F2] });
    expect(rep.findings.length).toBe(rep.summary.total);
    for (const f of rep.findings) expect([F1, F2]).toContain(f.file);
    expect(rep.findings.some((f) => f.rule === 'Q2L-import-cycle')).toBe(false); // 项目级规则跳过
  }, 120_000);

  it('单个文件 → filesScanned=1（范围入口可用且只扫该文件）', () => {
    const r = scan([F1]);
    expect(r.status, r.stderr).toBe(0);
    const rep = r.report as Report;
    expect(rep.filesScanned).toBe(1);
    expect(rep.scope?.matched).toBe(1);
    expect(rep.findings.every((f) => f.file === F1)).toBe(true);
  }, 120_000);
});

describe('R58-C5 · 护栏（未知路径 / gate 拒绝 / 互斥 / 只读）', () => {
  it('未知路径（不在扫描范围）→ exit 2；目录不是文件 → exit 2', () => {
    const missing = runCli(['--quiet', '--files', 'server/src/nope.ts']);
    expect(missing.status).toBe(2);
    expect(missing.stderr).toContain('--files');
    const dirPath = runCli(['--quiet', '--files', 'server/src']);
    expect(dirPath.status).toBe(2);
  }, 120_000);

  it('--gate / --update-baseline + --files → exit 2 拒绝（门禁只认全量口径）；基线逐字节不变', () => {
    const before = readFileSync(baselinePath, 'utf8');
    const gate = runCli(['--quiet', '--files', F1, '--gate']);
    expect(gate.status).toBe(2);
    expect(gate.stderr).toContain('--gate');
    const upd = runCli(['--quiet', '--files', F1, '--update-baseline']);
    expect(upd.status).toBe(2);
    expect(readFileSync(baselinePath, 'utf8')).toBe(before);
  }, 120_000);

  it('--files 与 --changed 互斥 → exit 2', () => {
    const r = runCli(['--quiet', '--files', F1, '--changed']);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('互斥');
  }, 120_000);

  it('接线：package.json review:scoped；源码含 scoped 模式与 projectLevel 字段', () => {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
    expect(pkg.scripts?.['review:scoped']).toContain('scripts/review/cross-review.mjs');
    expect(pkg.scripts?.['review:scoped']).toContain('--files');
    const src = readFileSync(cliFile, 'utf8');
    expect(src).toContain("mode: scopedList ? 'scoped'");
    expect(src).toContain('projectLevel: !changedMap && !scopedList');
    expect(src).toContain('--gate / --update-baseline 需要全量口径');
  });
});
