/**
 * 判据 · 需求侧闭环「不需要」闸（R143-C1 · attribution=human）。
 *
 * 背景：100+ 轮六道硬闸全管「该不该做/怎么做」，缺「需不需要」；
 * gaps.jsonl 15 行停滞 11 天、CAPABILITY-LEDGER 停更在轮 54、H1/H2/H3/H5 未闭合。
 * 本判据钉住：候选立项在判据层机械判 NEEDED / NO_NEED / UNKNOWN，
 * NO_NEED 四类（gap 已结、已阻塞、未到期、判据已覆盖）不得进入派单。
 */
import { describe, expect, it } from 'vitest';
import { assessNecessity, demandSnapshot } from '../../../scripts/lib/demand-necessity.mjs';

const ctx = {
  gaps: [
    { id: 'G-OPEN', status: 'open', area: 'iteration', at: '2026-12-21T00:00:00.000Z' },
    { id: 'G-DONE', status: 'resolved', area: 'judge', at: '2026-12-20T00:00:00.000Z' },
  ],
  blocked: [
    { id: 'BLK-01', status: 'blocked', type: 'permission', gap_id: 'G-BLK', recheck_date: null },
  ],
  deferred: [
    { id: 'R6-C4', status: 'deferred', recheck_date: '2027-01-08', gap_id: 'G-LATER' },
  ],
  criteria: ['server/tests/scripts/check-target-preflight.test.ts'],
  today: '2027-01-01',
};

describe('需求侧「不需要」闸 · 判据先行', () => {
  it('open gap 且无阻塞/覆盖 → NEEDED', () => {
    const r = assessNecessity({ id: 'C1', gap_id: 'G-OPEN', target: 'server/src/new.ts' }, ctx);
    expect(r.decision).toBe('NEEDED');
  });

  it('NO_NEED · gap 已 verified/resolved', () => {
    const r = assessNecessity({ id: 'C2', gap_id: 'G-DONE', target: 'server/src/x.ts' }, ctx);
    expect(r.decision).toBe('NO_NEED');
    expect(r.reason).toMatch(/resolved|verified/);
  });

  it('NO_NEED · 已在 blocked-register 且未到恢复条件', () => {
    const r = assessNecessity({ id: 'C3', gap_id: 'G-BLK', target: 'server/src/y.ts' }, ctx);
    expect(r.decision).toBe('NO_NEED');
    expect(r.reason).toMatch(/blocked/);
  });

  it('NO_NEED · 已在 deferred-queue 且未到期', () => {
    const r = assessNecessity({ id: 'C4', gap_id: 'G-LATER', target: 'server/src/z.ts' }, ctx);
    expect(r.decision).toBe('NO_NEED');
    expect(r.reason).toMatch(/not_yet_due/);
  });

  it('NO_NEED · 靶区已被既有判据覆盖', () => {
    const r = assessNecessity({ id: 'C5', gap_id: 'G-OPEN', target: 'server/tests/scripts/check-target-preflight.test.ts' }, ctx);
    expect(r.decision).toBe('NO_NEED');
    expect(r.reason).toMatch(/covered/);
  });

  it('证据不足 → UNKNOWN，不臆断为 NEEDED', () => {
    const r = assessNecessity({ id: 'C6', gap_id: 'G-MISSING', target: 'server/src/q.ts' }, ctx);
    expect(r.decision).toBe('UNKNOWN');
  });

  it('需求侧快照可复算：open gap 停滞天数、阻塞与负债读数、H1–H5 门态', () => {
    const snap = demandSnapshot({ ...ctx, gates: { H1: 'UNEXEC', H4: '达标' } });
    expect(snap.openGaps).toBe(1);
    expect(snap.stagnantDays).toBe(11);
    expect(snap.blockedCount).toBe(1);
    expect(snap.deferredCount).toBe(1);
    expect(snap.gates.H1).toBe('UNEXEC');
    expect(demandSnapshot({ ...ctx, gates: { H1: 'UNEXEC', H4: '达标' } })).toEqual(snap);
  });
});
