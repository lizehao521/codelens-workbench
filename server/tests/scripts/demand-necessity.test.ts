/**
 * 判据 · 需求侧闭环「不需要」闸（R143-C1 · attribution=human）。
 *
 * 背景：100+ 轮六道硬闸全管「该不该做/怎么做」，缺「需不需要」；
 * gaps.jsonl 15 行停滞 11 天、CAPABILITY-LEDGER 停更在轮 54、H1/H2/H3/H5 未闭合。
 * 本判据钉住：候选立项在判据层机械判 NEEDED / NO_NEED / UNKNOWN，
 * NO_NEED 四类（gap 已结、已阻塞、未到期、判据已覆盖）不得进入派单。
 */
import { describe, expect, it } from 'vitest';
import { assessNecessity, demandSnapshot, foldGapRecords, lastLedgerScanDate } from '../../../scripts/lib/demand-necessity.mjs';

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

describe('R148-T1 · append-only 账本折叠（同 id 后写覆盖前写 · attribution=human）', () => {
  const raw = [
    { id: 'GAP-02', status: 'open', area: 'policy', at: '2026-12-20T00:00:00.000Z' },
    { id: 'GAP-03', status: 'open', area: 'rsi-live', at: '2026-12-20T00:00:00.000Z' },
    { id: 'GAP-02', status: 'resolved', area: 'policy', at: '2027-01-02T00:00:00.000Z', evidence: '核销' },
  ];

  it('同 id 追加 resolved 行 → 折叠取最新记录，不改写输入历史行', () => {
    const folded = foldGapRecords(raw);
    expect(folded.length).toBe(2);
    expect(folded.find((g) => g.id === 'GAP-02')!.status).toBe('resolved');
    expect(folded.find((g) => g.id === 'GAP-03')!.status).toBe('open');
    expect(raw[0].status).toBe('open'); // 原数组（历史行）未被改写
  });

  it('assessNecessity：核销追加行之后同 id 候选判 NO_NEED · gap_resolved', () => {
    const r = assessNecessity({ id: 'C-APPEND', gap_id: 'GAP-02' }, { gaps: raw, today: '2027-01-02' });
    expect(r.decision).toBe('NO_NEED');
    expect(r.reason).toBe('gap_resolved:resolved');
  });

  it('demandSnapshot：totalGaps 按去重后 id 计，open 不含已核销', () => {
    const snap = demandSnapshot({ gaps: raw, today: '2027-01-02' });
    expect(snap.totalGaps).toBe(2);
    expect(snap.openGaps).toBe(1);
    expect(snap.stagnantDays).toBe(13);
  });
});

describe('R148-T2 · 账本扫描日期取最后一次匹配（历史段保留 + 末尾追加）· attribution=human', () => {
  it('旧段在前、新段追加在末尾 → 取新段日期', () => {
    const text = [
      '> 最近扫描：**2026-12-24（轮 54 · 历史段保留）** 工具 30 注册 / 29 个',
      '## 2027-01-02 真扫刷新',
      '> 最近扫描：**2027-01-02（R148-T2 · 真扫刷新）** 工具 30 注册 / 29 个',
    ].join('\n');
    expect(lastLedgerScanDate(text)).toBe('2027-01-02');
  });

  it('无扫描日期 → 空串（调用方回落「未知」，不抛错）', () => {
    expect(lastLedgerScanDate('无扫描')).toBe('');
    expect(lastLedgerScanDate('')).toBe('');
  });
});
