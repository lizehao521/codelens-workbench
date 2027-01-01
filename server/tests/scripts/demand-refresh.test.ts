/**
 * 判据 · 需求侧闭环② 账本回灌建议（R144-C1 · attribution=human）。
 *
 * 钉住：只读派生建议、绝不自动改写 gaps.jsonl / CAPABILITY-LEDGER.md；
 * 核销候选必须带判据证据；新增草案 ≤3 条；同输入逐字节一致。
 */
import { describe, expect, it } from 'vitest';
import { buildProposal } from '../../../scripts/lib/demand-refresh.mjs';

const day = (s: string) => Date.parse(s);
const ctx = {
  today: '2027-01-02',
  gaps: [
    { id: 'GAP-01', status: 'open', area: 'policy', at: '2026-12-21T00:00:00.000Z', finding: '策略版本空转' },
    { id: 'GAP-02', status: 'open', area: 'unknown_area', at: '2026-12-21T00:00:00.000Z', finding: '无对应判据的缺口' },
    { id: 'GAP-03', status: 'verified', area: 'judge', at: '2026-12-20T00:00:00.000Z', finding: '已验证' },
  ],
  blocked: [
    { id: 'BLK-01', status: 'blocked', type: 'permission', gap_id: 'N-B2' },
  ],
  deferred: [{ id: 'R6-C4', status: 'deferred', recheck_date: '2027-01-08' }],
  ledgerScanDate: '2026-12-24',
  criteriaFiles: ['server/tests/policy-empty-spin-gate.test.ts'],
  hotspots: ['server/src (86170 lines)'],
};

describe('需求侧闭环② · 账本回灌建议判据先行', () => {
  it('只输出只读派生建议，绝不改写 gaps.jsonl / CAPABILITY-LEDGER.md', () => {
    const r = buildProposal(ctx);
    expect(r.writes).toEqual([]);
    expect(r.text).toContain('待人工核销');
    expect(r.text).toContain('待人工确认');
  });

  it('核销候选必须带判据/变更证据；无证据的 open gap 不列核销', () => {
    const r = buildProposal(ctx);
    expect(r.retireCandidates.length).toBe(1);
    expect(r.retireCandidates[0].gap_id).toBe('GAP-01');
    expect(r.retireCandidates[0].evidence).toContain('policy-empty-spin-gate.test.ts');
    expect(r.text).not.toContain('GAP-02 |');
  });

  it('新增候选不超过 3 条，每条带证据与复检命令', () => {
    const r = buildProposal(ctx);
    expect(r.newCandidates.length).toBeLessThanOrEqual(3);
    for (const c of r.newCandidates) {
      expect(c.evidence.length).toBeGreaterThan(0);
      expect(c.recheck.length).toBeGreaterThan(0);
    }
  });

  it('账本漂移天数可复算（ledgerScanDate → today）', () => {
    const r = buildProposal(ctx);
    expect(r.ledgerDriftDays).toBe(Math.floor((day('2027-01-02') - day('2026-12-24')) / 86400000));
    expect(r.text).toContain('npm run ledger:scan -- --json');
  });

  it('同输入复算两次逐字节一致', () => {
    expect(buildProposal(ctx).text).toBe(buildProposal(ctx).text);
  });

  it('R148-T1：同 id 追加 resolved 核销行后不再列为核销候选（append-only 折叠）', () => {
    const gaps = [
      ...ctx.gaps,
      { id: 'GAP-01', status: 'resolved', area: 'policy', at: '2027-01-02T00:00:00.000Z', finding: '已核销' },
    ];
    const r = buildProposal({ ...ctx, gaps });
    expect(r.retireCandidates.length).toBe(0);
    expect(r.text).not.toContain('GAP-01 |');
  });
});
