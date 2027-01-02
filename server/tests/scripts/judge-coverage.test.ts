/**
 * R149-C2 判据：scripts/judge-coverage.mjs 的解析 / 阈值边界 / 缺口清单 / 逐字节复算。
 * attribution=human（tests 与 scripts 属人所有）。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildReadings,
  canonicalJson,
  computeH5Stats,
  evaluateThreshold,
  parseCoverage,
  renderReport,
} from '../../../scripts/lib/judge-coverage.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const key = (f: string) => `/repo/server/src/services/judge/${f}`;
const m = (total: number, covered: number, pct: number) => ({ total, covered, pct });

function synthetic() {
  const summary: Record<string, unknown> = {
    total: { lines: m(100, 90, 90), statements: m(120, 100, 83.33), functions: m(20, 18, 90), branches: m(40, 30, 75) },
    [key('a.ts')]: { lines: m(10, 8, 80), statements: m(12, 8, 66.67), functions: m(2, 1, 50), branches: m(4, 2, 50) },
    [key('b.ts')]: { lines: m(90, 82, 91.11), statements: m(108, 92, 85.19), functions: m(18, 17, 94.44), branches: m(36, 28, 77.78) },
    '/repo/server/src/other.ts': { lines: m(50, 0, 0), statements: m(50, 0, 0), functions: m(5, 0, 0), branches: m(10, 0, 0) },
  };
  const finalJson: Record<string, unknown> = {
    [key('a.ts')]: {
      statementMap: { 0: { start: { line: 3 } }, 1: { start: { line: 4 } }, 2: { start: { line: 8 } }, 3: { start: { line: 9 } } },
      s: { 0: 0, 1: 0, 2: 0, 3: 5 },
    },
    [key('b.ts')]: { statementMap: { 0: { start: { line: 1 } } }, s: { 0: 2 } },
    '/repo/server/src/other.ts': { statementMap: { 0: { start: { line: 1 } } }, s: { 0: 0 } },
  };
  return { summary, finalJson };
}

const META = {
  generatedAt: '2027-01-02T00:00:00.000Z', durationSec: 12.3, nodeVersion: 'v24.13.0', vitestVersion: '4.0.0',
  coverageVersion: '5.1.2', testSummary: 'Test Files 1 passed (1) · Tests 2 passed (2)',
  command: 'node scripts/judge-coverage.mjs', testFiles: ['tests/judge-criteria.test.ts'],
};

describe('R149-C2 judge-coverage 库', () => {
  it('解析合成 summary：只收 judge 前缀、文件排序、合计与未覆盖语句区间可复算', () => {
    const { summary, finalJson } = synthetic();
    const cov = parseCoverage(summary, finalJson, { root: '/repo' });
    expect(cov.files.map((f: { file: string }) => f.file)).toEqual([
      'server/src/services/judge/a.ts', 'server/src/services/judge/b.ts',
    ]);
    expect(cov.files[0].lines).toEqual({ total: 10, covered: 8, pct: 80 });
    expect(cov.totals.lines).toEqual({ total: 100, covered: 90, pct: 90 });
    expect(cov.uncovered).toEqual([
      { file: 'server/src/services/judge/a.ts', statementsUncovered: 3, lines: [3, 4, 8], ranges: '3-4, 8' },
    ]);
  });

  it('阈值 95% 判定边界：95 通过、94.99 差 0.01pp、95.01 通过', () => {
    expect(evaluateThreshold(95)).toEqual({ threshold: 95, pct: 95, pass: true, gapPp: 0 });
    expect(evaluateThreshold(94.99)).toEqual({ threshold: 95, pct: 94.99, pass: false, gapPp: 0.01 });
    expect(evaluateThreshold(95.01).pass).toBe(true);
    expect(evaluateThreshold(0).gapPp).toBe(95);
  });

  it('未达阈值时列出缺口文件与未覆盖行；达标时不列缺口', () => {
    const { summary, finalJson } = synthetic();
    const below = buildReadings({ summary, finalJson, root: '/repo' });
    expect(below.verdict).toEqual({ threshold: 95, pct: 90, pass: false, gapPp: 5 });
    expect(below.gaps.map((g: { file: string }) => g.file)).toEqual([
      'server/src/services/judge/a.ts', 'server/src/services/judge/b.ts',
    ]);
    expect(below.gaps[0]).toMatchObject({ linesPct: 80, uncoveredRanges: '3-4, 8' });
    const text = renderReport({ readings: below, meta: META });
    expect(text).toContain('未达标（差 5 个百分点）');
    expect(text).toContain('## 3. 缺口清单（行覆盖率 < 95% 的文件 / 未覆盖语句起始行）');
    expect(text).toContain('3-4, 8');

    const okSummary = {
      total: { ...(summary.total as object), lines: m(100, 96, 96) },
      [key('a.ts')]: { lines: m(10, 10, 100), statements: m(12, 9, 75), functions: m(2, 1, 50), branches: m(4, 2, 50) },
      [key('b.ts')]: { lines: m(90, 82, 91.11), statements: m(108, 92, 85.19), functions: m(18, 17, 94.44), branches: m(36, 28, 77.78) },
    };
    const ok = buildReadings({ summary: okSummary, finalJson: {}, root: '/repo' });
    expect(ok.verdict).toMatchObject({ pct: 96, pass: true, gapPp: 0 });
    expect(ok.gaps.map((g: { file: string }) => g.file)).toEqual(['server/src/services/judge/b.ts']);
    expect(ok.gaps[0].uncoveredRanges).toBe('');
    expect(renderReport({ readings: ok, meta: META })).toContain('未覆盖语句起始行');

    const clean = buildReadings({
      summary: { total: { ...(summary.total as object), lines: m(100, 100, 100) }, [key('a.ts')]: { lines: m(100, 100, 100), statements: m(1, 1, 100), functions: m(1, 1, 100), branches: m(1, 1, 100) } },
      finalJson: {},
      root: '/repo',
    });
    expect(clean.gaps).toEqual([]);
    expect(renderReport({ readings: clean, meta: META })).toContain('| — | — | — | 无缺口 |');
  });

  it('同输入逐字节一致：两次独立解析+渲染输出完全相同；canonicalJson 与键序无关', () => {
    const a = synthetic();
    const b = synthetic();
    const r1 = buildReadings({ summary: a.summary, finalJson: a.finalJson, root: '/repo' });
    const r2 = buildReadings({ summary: b.summary, finalJson: b.finalJson, root: '/repo' });
    const t1 = renderReport({ readings: r1, meta: META });
    const t2 = renderReport({ readings: r2, meta: META });
    expect(t1).toBe(t2);
    expect(canonicalJson(r1)).toBe(canonicalJson(JSON.parse(JSON.stringify(r1))));
    expect(canonicalJson({ b: 1, a: [2, { d: 3, c: 4 }] })).toBe(canonicalJson({ a: [2, { c: 4, d: 3 }], b: 1 }));
    expect(t1).toContain('<!-- judge-coverage:readings:start -->');
    expect(t1).toContain('<!-- judge-coverage:readings:end -->');
  });

  it('H5 环节统计可复算：按官方载体 phase-criteria.ts 解析，6 环节均有判据+smoke 且文件存在', () => {
    const h5 = computeH5Stats(ROOT);
    expect(h5.phaseCount).toBe(6);
    expect(h5.envs.map((e: { phase: string }) => e.phase)).toEqual(['派单', '判据', '闸门', '账本', '调度', '工具调用']);
    expect(h5.criterionOkCount).toBe(6);
    expect(h5.smokeOkCount).toBe(6);
    expect(h5.allFilesExist).toBe(true);
    for (const e of h5.envs) {
      expect(e.criteria.length).toBeGreaterThanOrEqual(1);
      expect(e.smoke.length).toBeGreaterThanOrEqual(1);
      expect(e.criterionOk).toBe(true);
    }
    expect(h5.envs[0].smoke[0]).toMatchObject({ path: 'server/tests/tools/rsi-exec.smoke.test.ts', exists: true });
    expect(h5).toEqual(computeH5Stats(ROOT));
  });
});
