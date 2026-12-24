/**
 * 轮 53 · R53-C1 判据：双向审查「评审合并层（judge）」—— findings 按 (file,line) 聚簇。
 *
 * 对标差距 1（Qodo judge agent：合并 findings / 去重 / 滤低置信 → 单条评审意见）：
 * 双向审查按规则各自产出 findings，同一位置常被多条规则命中（X2L-cross-hotspot +
 * Q2L-long-function + Q2L-high-cyclomatic …）→ 报告是复读条目。
 *
 * 本轮判据钉死：
 *   1) 纯函数 `mergeFindings`：同 (file,line) 聚簇 / 最高严重级 / rules 去重 / 统计自洽；
 *   2) 静态接线：`cross-review.mjs` 真的调用合并层且 report 带 clusters；
 *   3) e2e：真跑一次 cross-review（本仓）——report.clusters 与 summary 读数自洽，
 *      gate 口径不动（无 --gate 时照常 0 退出）。
 *
 * 为什么不做「滤低置信」：规则是确定性 AST 判定，无置信度参数；CodeLens 的低置信
 * 对应物 = 严重级分层（P3/P2 不随 --fail-on P0,P1 阻断）。丢 findings 会静默洗绿。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const mergeLib = path.join(repoRoot, 'scripts', 'review', 'lib', 'merge-findings.mjs');
const crossReview = path.join(repoRoot, 'scripts', 'review', 'cross-review.mjs');

type Finding = { rule: string; severity: string; direction: string; file: string; line: number; symbol?: string };
type Cluster = { file: string; line: number; severity: string; rules: string[]; count: number; symbols: string[] };
type Merged = { clusters: Cluster[]; stats: { findings: number; clusters: number; merged: number; multi: number } };

const loadMerge = async (): Promise<{ mergeFindings: (f: Finding[]) => Merged }> =>
  (await import(pathToFileURL(mergeLib).href)) as { mergeFindings: (f: Finding[]) => Merged };

const f = (rule: string, severity: string, file: string, line: number, symbol = 'fn'): Finding => ({
  rule, severity, direction: 'quality->logic', file, line, symbol,
});

describe('R53-C1 · 合并层纯函数（同位置多规则 → 一簇）', () => {
  it('同 (file,line) 两规则 → 1 簇：rules 去重、count=2、severity 取最高', async () => {
    const { mergeFindings } = await loadMerge();
    const r = mergeFindings([
      f('Q2L-long-function', 'P3', 'a.ts', 10),
      f('L2Q-empty-catch', 'P1', 'a.ts', 10),
    ]);
    expect(r.clusters).toHaveLength(1);
    expect(r.clusters[0]).toMatchObject({ file: 'a.ts', line: 10, severity: 'P1', count: 2 });
    expect(r.clusters[0]!.rules).toEqual(['Q2L-long-function', 'L2Q-empty-catch']);
    expect(r.stats).toEqual({ findings: 2, clusters: 1, merged: 1, multi: 1 });
  });

  it('不同行不合并；P0 优先（与输入顺序无关）；簇按严重级 → 条数排序', async () => {
    const { mergeFindings } = await loadMerge();
    const r = mergeFindings([
      f('Q2L-deep-nesting', 'P2', 'b.ts', 3),
      f('L2Q-nan-compare', 'P0', 'a.ts', 9),
      f('Q2L-long-function', 'P3', 'a.ts', 9),
      f('Q2L-high-cyclomatic', 'P2', 'c.ts', 1),
      f('Q2L-long-function', 'P3', 'c.ts', 1),
    ]);
    expect(r.clusters.map((c) => `${c.file}:${c.line}`)).toEqual(['a.ts:9', 'c.ts:1', 'b.ts:3']);
    expect(r.clusters[0]!.severity).toBe('P0');
    expect(r.stats).toEqual({ findings: 5, clusters: 3, merged: 2, multi: 2 });
  });

  it('统计自洽：sum(count) === findings；空数组 / 脏输入不炸', async () => {
    const { mergeFindings } = await loadMerge();
    const many = [f('A', 'P2', 'x.ts', 1), f('B', 'P3', 'x.ts', 1), f('C', 'P1', 'y.ts', 2), f('D', 'P1', 'z.ts', 3)];
    const r = mergeFindings(many);
    expect(r.clusters.reduce((n, c) => n + c.count, 0)).toBe(many.length);
    expect(r.stats.merged).toBe(many.length - r.stats.clusters);
    const empty = mergeFindings([] as Finding[]);
    expect(empty.clusters).toEqual([]);
    expect(empty.stats).toEqual({ findings: 0, clusters: 0, merged: 0, multi: 0 });
    const dirty = mergeFindings([null as unknown as Finding, f('A', 'P2', 'x.ts', 1)]);
    expect(dirty.stats.findings).toBe(2);
  });
});

describe('R53-C1 · 接线（主脚本真的用合并层，不改 gate 口径）', () => {
  it('cross-review.mjs 调用 mergeFindings 且 report 带 clusters / summary 读数', () => {
    const src = readFileSync(crossReview, 'utf8');
    expect(src).toContain("import { mergeFindings } from './lib/merge-findings.mjs'");
    expect(src).toContain('const merged = mergeFindings(findings)');
    expect(src).toContain('clusters: merged.clusters');
    expect(src).toContain('mergedDuplicates: merged.stats.merged');
    // gate 仍按 (rule, file) 与基线比较 —— 不得改成按簇计数（否则多行折叠 = 放宽闸门）
    expect(src).toContain('byRuleFile');
  });
});

describe('R53-C1 · e2e（本仓真跑一次：读数自洽 + gate 语义未变）', () => {
  it('--json 报告含 clusters 且与 findings 对账一致', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cl-cross-review-'));
    const out = path.join(dir, 'cross.json');
    try {
      const r = spawnSync(process.execPath, [crossReview, '--quiet', '--json', out], {
        cwd: repoRoot,
        encoding: 'utf8',
        timeout: 120_000,
      });
      expect(r.status, `stderr: ${r.stderr}`).toBe(0);
      const report = JSON.parse(readFileSync(out, 'utf8')) as {
        summary: { total: number; clusters: number; mergedDuplicates: number; multiRuleClusters: number };
        clusters: Cluster[];
        findings: Finding[];
      };
      expect(report.findings.length).toBe(report.summary.total);
      expect(report.clusters.length).toBe(report.summary.clusters);
      expect(report.summary.mergedDuplicates).toBe(report.summary.total - report.summary.clusters);
      expect(report.clusters.reduce((n, c) => n + c.count, 0)).toBe(report.summary.total);
      expect(report.clusters.filter((c) => c.count > 1).length).toBe(report.summary.multiRuleClusters);
      for (const c of report.clusters.slice(0, 50)) {
        expect(typeof c.file).toBe('string');
        expect(typeof c.line).toBe('number');
        expect(Array.isArray(c.rules)).toBe(true);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
