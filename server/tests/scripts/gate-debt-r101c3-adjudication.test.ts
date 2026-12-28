/**
 * 轮 104 · R101-C3 判据：76 项 P2/P3 增量的裁决落盘（不落基线 · 入债务台账）。
 *
 * 诊断（轮 104 实测，`docs/review/round104-gate-baseline.json`）：
 *   - `cross-review --gate` **PASS**，阻断 0（R101-C2 修完后 P1 归零），
 *     未结回归 76 项全部是 P2（20）/ P3（56）—— 不阻断，但也没有任何载体记着它们；
 *   - `docs/review/gate-debt.json`（12-26 快照）仍是 **79 回归 / 4 阻断**，
 *     `--reconcile` 实测 **exit 1**：added 1 / grown 1 / shrunk 1 / cleared 4
 *     → 台账与真实读数**漂移**，仍在报 4 条早已修完的 P1 阻断（台账空转）。
 *
 * 裁决：76 项 P2/P3 **不落基线**（`--update-baseline` = 把存量回归合法化，须单独立辩），
 * 一律进债务台账（刷新快照），逐条可见、只许下降。裁决书 = `round104-gate-adjudication.json`。
 *
 * 本轮判据钉死：
 *   1) 台账 == 本轮实测读数（键集 / regressions / blocking 一致，不漂移）；
 *   2) 反作弊：76 项全部未进 `review-baseline.json`（base < now → 闸仍会报它们）；
 *   3) 口径未放宽：failOn 仍是 [P0,P1]，P2/P3 不阻断（裁决≠降门槛）；
 *   4) 欠条不丢：76 项逐条在台账 items 里且 blocking=false，`passed=true`；
 *   5) 裁决书落盘：decision=debt-only，counts 与实读一致（裁决不是口头承诺）。
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const ledgerPath = path.join(repoRoot, 'docs', 'review', 'gate-debt.json');
const reportPath = path.join(repoRoot, 'docs', 'review', 'round104-gate-baseline.json');
const baselinePath = path.join(repoRoot, 'scripts', 'review', 'review-baseline.json');

type Reg = { rule: string; severity: string; file: string; base: number; now: number; delta: number };
type Item = Reg & { blocking: boolean };
type Ledger = {
  snapshotAt: string;
  failOn: string[];
  passed: boolean;
  totals: { regressions: number; blocking: number; bySeverity: Record<string, number> };
  items: Item[];
};
type Report = { generatedAt: string; gate: { passed: boolean; blockingCount: number; failOn: string[]; regressions: Reg[] } };
type Baseline = { byRuleFile: Record<string, Record<string, number>> };

const key = (r: { rule: string; file: string }): string => `${r.rule}@@${r.file}`;
const readJson = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8')) as T;
const ledger = readJson<Ledger>(ledgerPath);
const report = readJson<Report>(reportPath);
const baseline = readJson<Baseline>(baselinePath);
const regs = report.gate.regressions;

describe('R101-C3 · 76 项 P2/P3 增量的裁决（不落基线 · 入债务台账）', () => {
  it('① 台账 == 本轮实测读数：键集 / regressions / blocking 一致，无漂移', () => {
    expect(existsSync(ledgerPath)).toBe(true);
    expect(ledger.items.map(key).sort()).toEqual(regs.map(key).sort());
    expect(ledger.totals.regressions).toBe(regs.length);
    expect(ledger.totals.blocking).toBe(report.gate.blockingCount);
    expect(ledger.totals.blocking).toBe(0);
    expect(ledger.passed).toBe(true);
    // 快照时间不早于本轮报告（刷新过 = 不是旧快照）
    expect(ledger.snapshotAt.localeCompare(report.generatedAt)).toBeGreaterThan(0);
  });

  it('② 反作弊：76 项全部未进 review-baseline（base < now → 闸仍会报它们）', () => {
    expect(regs.length).toBeGreaterThan(0);
    for (const r of regs) {
      const base = baseline.byRuleFile?.[r.rule]?.[r.file] ?? 0;
      expect(base, `${r.rule} ${r.file} 已落基线（洗绿）`).toBe(r.base);
      expect(r.now, `${r.rule} ${r.file} 未构成回归`).toBeGreaterThan(base);
      expect(r.delta).toBe(r.now - base);
    }
  });

  it('③ 口径未放宽：failOn=[P0,P1]，76 项全为 P2/P3 且不阻断', () => {
    expect(ledger.failOn).toEqual(['P0', 'P1']);
    expect(report.gate.failOn).toEqual(['P0', 'P1']);
    expect(regs.every((r) => r.severity === 'P2' || r.severity === 'P3')).toBe(true);
    expect(ledger.items.every((i) => i.blocking === false)).toBe(true);
    expect(ledger.totals.bySeverity.P0 ?? 0).toBe(0);
    expect(ledger.totals.bySeverity.P1 ?? 0).toBe(0);
  });

  it('④ 欠条不丢：76 项逐条在台账 items 里（rule+file 键），不折叠不丢弃', () => {
    const keys = new Set(ledger.items.map(key));
    const missing = regs.map(key).filter((k) => !keys.has(k));
    expect(missing).toEqual([]);
    expect(new Set(ledger.items.map(key)).size).toBe(ledger.items.length);
  });

  it('⑤ 裁决书落盘：decision=debt-only、账本指向 gate-debt.json、计数与本轮读数一致', () => {
    const adjPath = path.join(repoRoot, 'docs', 'review', 'round104-gate-adjudication.json');
    expect(existsSync(adjPath)).toBe(true);
    const adj = readJson<{
      decision: string;
      ticket: string;
      ledger: string;
      counts: { total: number; P2: number; P3: number; blocking: number };
    }>(adjPath);
    expect(adj.decision).toBe('debt-only');
    expect(adj.ticket).toBe('R101-C3');
    expect(adj.ledger.replace(/\\/g, '/')).toBe('docs/review/gate-debt.json');
    expect(adj.counts.total).toBe(regs.length);
    expect(adj.counts.P2).toBe(regs.filter((r) => r.severity === 'P2').length);
    expect(adj.counts.P3).toBe(regs.filter((r) => r.severity === 'P3').length);
    expect(adj.counts.blocking).toBe(0);
  });
});
