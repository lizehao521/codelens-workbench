/**
 * R149-B5 characterization：RsiDashboardModal.tsx 子组件抽到同目录新 tsx，主文件只留壳。
 * attribution=human（tests 属人所有）。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { formatDateTime, isStructuredEval, pct } from '../src/components/kernel/rsi-dashboard-helpers';
import type { RsiEval } from '../src/services/api';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/components/kernel');
const read = (f: string) => readFileSync(path.join(DIR, f), 'utf8');
const PARTS = [
  'rsi-dashboard-helpers.ts',
  'RsiDashboardBlocks.tsx',
  'RsiDashboardSummary.tsx',
  'RsiDashboardPassRate.tsx',
  'RsiDashboardSuite.tsx',
  'RsiDashboardGeneration.tsx',
  'RsiDashboardRules.tsx',
] as const;

describe('R149-B5 RsiDashboardModal 拆分', () => {
  it('主文件只留壳：≤300 行、导出与 props 不变、子块均来自同目录新文件', () => {
    const modal = read('RsiDashboardModal.tsx');
    expect(modal.split('\n').length).toBeLessThanOrEqual(300);
    expect(modal).toContain('export function RsiDashboardModal({ open, onClose, sessionId }: RsiDashboardModalProps)');
    expect(modal).toContain("import { SummaryTiles } from './RsiDashboardSummary';");
    expect(modal).toContain("import { SuiteSection } from './RsiDashboardSuite';");
    for (const gone of ['function SummaryTiles(', 'function PassRateSection(', 'function SuiteSection(', 'function GenerationSection(', 'function RulesSection(', 'function ErrorBlock(', 'function DataVersionNotice(']) {
      expect(modal).not.toContain(gone);
    }
  });

  it('抽出的 7 个文件各 ≤300 行且导出对应子组件', () => {
    for (const f of PARTS) expect(read(f).split('\n').length, f).toBeLessThanOrEqual(300);
    expect(read('RsiDashboardBlocks.tsx')).toMatch(/export function (EmptyBlock|ErrorBlock|DataVersionNotice)\(/);
    expect(read('RsiDashboardSummary.tsx')).toContain('export function SummaryTiles(');
    expect(read('RsiDashboardPassRate.tsx')).toContain('export function PassRateSection(');
    expect(read('RsiDashboardPassRate.tsx')).toContain('export function BaselineTable(');
    expect(read('RsiDashboardSuite.tsx')).toContain('export function SuiteSection(');
    expect(read('RsiDashboardGeneration.tsx')).toContain('export function GenerationSection(');
    expect(read('RsiDashboardRules.tsx')).toContain('export function RulesSection(');
  });

  it('helpers 行为原样：pct / formatDateTime / isStructuredEval', () => {
    expect(pct(0.5)).toBe('50%');
    expect(pct(0.3333)).toBe('33.3%');
    expect(pct(null)).toBe('—');
    expect(formatDateTime(0)).toBe('时间未知');
    expect(formatDateTime(1700000000000)).not.toBe('时间未知');
    const base = { runId: 1, suites: [], denominator: null, total: null, passed: null } as unknown as RsiEval;
    expect(isStructuredEval(null)).toBe(false);
    expect(isStructuredEval({ ...base, source: 'structured' })).toBe(true);
    expect(isStructuredEval({ ...base, source: 'detail_only' })).toBe(false);
    expect(isStructuredEval({ ...base, denominator: 10 })).toBe(true);
    expect(isStructuredEval(base)).toBe(false);
  });
});
