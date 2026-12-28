/**
 * 轮 102 · R101-C2 判据：`executor.service.ts` 的交叉热点 2→3 回归 —— B 侧根因是超长行。
 *
 * 缺口（R101-G2 · 轮 101 另立单）：CI 阻断门禁 `cross-review --gate` 的**唯一 P1 阻断**是
 * `X2L-cross-hotspot server/src/services/tools/executor.service.ts (2→3)`。轮 101 把它
 * 判为「独立根因，另立单」未修。交叉热点 = 同一函数同时命中 A（逻辑→质量）与
 * B（质量→逻辑）两个方向。
 *
 * 根因（本轮实测）：新增热点是 `executeBatch`（L185，C=9，25 行）——
 *   A 侧 = `L2Q-await-in-loop`（L189，循环内 await，真信号，不动）
 *   B 侧 = `Q2L-long-line`（L194，249 字符 > 阈值 220）
 * B 侧的唯一触发源就是那一行超长行。拆行后 B 侧消失 → 热点消失。
 *
 * 本轮钉死（三条）：
 *   1) 纯规则：`Q2L-long-line` 阈值 220 —— 249 字符的代码行必被判出（判别力，防规则被
 *      整体关掉）；拆行后的写法不再被判出。
 *   2) e2e：本仓真跑 `--gate` —— `executor.service.ts` 的 `Q2L-long-line` 计数 ≤4、
 *      该文件不再是 `X2L-cross-hotspot` 的回归项。
 *   3) 不洗绿：`--gate` 阻断项**从 1 降到 0**（不许靠 `--update-baseline` 刷基线换绿）。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const ruleLib = path.join(repoRoot, 'scripts', 'review', 'rules', 'quality-to-logic.mjs');
const crossReview = path.join(repoRoot, 'scripts', 'review', 'cross-review.mjs');
const target = 'server/src/services/tools/executor.service.ts';

type Hit = { line: number; column: number; symbol: string; evidence: string };
type Rule = { id: string; severity: string; check: (ctx: unknown) => Hit[] };

const loadRule = async (id: string): Promise<Rule> => {
  const mod = (await import(pathToFileURL(ruleLib).href)) as { RULES: Rule[] };
  const r = mod.RULES.find((x) => x.id === id);
  if (!r) throw new Error(`规则 ${id} 不存在`);
  return r;
};

const loadCtx = async (code: string): Promise<unknown> => {
  const ast = (await import(pathToFileURL(path.join(repoRoot, 'scripts', 'review', 'lib', 'ast.mjs')).href)) as {
    buildFileContext: (file: string, relPath: string, code: string, ts: unknown) => unknown;
    loadTypeScript: (root: string) => unknown;
  };
  return ast.buildFileContext('t.ts', 't.ts', code, ast.loadTypeScript(repoRoot));
};

describe('R101-C2 · Q2L-long-line 判别力（纯规则）', () => {
  it('249 字符的代码行被判出；拆行后的写法不再被判出', async () => {
    const rule = await loadRule('Q2L-long-line');
    expect(rule.severity).toBe('P3');

    // 249 字符：超阈值 220 → 必须判出（规则活着，没被整体关掉）
    const longLine = `export const x = ${'a'.repeat(230)};\n`;
    expect(longLine.length - 1).toBeGreaterThan(220);
    const longHits = rule.check(await loadCtx(longLine));
    expect(longHits.length, '超长行必须被判出').toBe(1);
    expect(longHits[0]!.line).toBe(1);

    // 拆行后：每行都在阈值内 → 不再判出
    const split = `export const x = [\n  ${'a'.repeat(100)},\n  ${'a'.repeat(100)},\n].join('');\n`;
    for (const l of split.split('\n')) expect(l.length).toBeLessThanOrEqual(220);
    expect(rule.check(await loadCtx(split))).toEqual([]);
  });
});

describe('R101-C2 · e2e（本仓真跑：该文件不再是交叉热点回归项）', () => {
  it('--gate 阻断项从 1 降到 0；executor.service.ts 不再进 X2L-cross-hotspot 回归', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cl-r102-'));
    const out = path.join(dir, 'cross.json');
    try {
      const r = spawnSync(process.execPath, [crossReview, '--quiet', '--gate', '--json', out], {
        cwd: repoRoot,
        encoding: 'utf8',
        timeout: 300_000,
      });
      const report = JSON.parse(readFileSync(out, 'utf8')) as {
        findings: { rule: string; severity: string; file: string; line: number; symbol?: string }[];
        summary: { byRule: Record<string, { count: number }> };
        gate?: { passed: boolean; regressions: { rule: string; severity: string; file: string; base: number; now: number }[]; blockingCount: number };
      };
      const gate = report.gate;
      expect(gate, '必须带 --gate 读数').toBeTruthy();
      if (!gate) return;

      // ① 该文件不再是交叉热点的回归项（本轮唯一 P1 阻断）
      const hotspotRegressions = gate.regressions.filter((x) => x.rule === 'X2L-cross-hotspot' && x.file === target);
      expect(hotspotRegressions, 'executor.service.ts 不得再是交叉热点回归').toEqual([]);

      // ② 阻断项归零（P0/P1 阈值）
      const blocking = gate.regressions.filter((x) => x.severity === 'P0' || x.severity === 'P1');
      expect(blocking, 'P0/P1 阻断项必须归零').toEqual([]);
      expect(gate.blockingCount).toBe(0);
      expect(gate.passed, '--gate 必须 PASS（不许靠刷基线换绿）').toBe(true);

      // ③ 规则仍在（没被关掉）：全仓 Q2L-long-line 仍产出 finding
      const longLineCount = report.findings.filter((f) => f.rule === 'Q2L-long-line').length;
      expect(longLineCount, 'Q2L-long-line 规则必须仍活着').toBeGreaterThan(0);

      // ④ 该文件超长行 ≤ 4（改前 5）
      const thisFileLongLines = report.findings.filter((f) => f.rule === 'Q2L-long-line' && f.file === target).length;
      expect(thisFileLongLines, 'executor.service.ts 超长行应从 5 降到 ≤4').toBeLessThanOrEqual(4);

      expect(typeof r.status).toBe('number');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 300_000);
});
