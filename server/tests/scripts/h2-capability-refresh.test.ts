/**
 * 判据 · H2 能力账本真扫 + R144 核销候选证据复核（R146-C1 · attribution=human）。
 *
 * 钉住：只读派生、不写 CAPABILITY-LEDGER.md / gaps.jsonl；真扫计数可复算；
 * 每条核销候选必须带真实证据结论；同输入逐字节一致。
 */
import { describe, expect, it } from 'vitest';
import { buildH2Report } from '../../../scripts/lib/h2-capability-refresh.mjs';

const ctx = {
  today: '2027-01-02',
  ledgerScanDate: '2026-12-24',
  scan: {
    toolFileCount: 29, registeredCount: 30, unregisteredDefs: 0,
    routeFileCount: 24, mountedCount: 24, timerFiles: 8,
    cliCount: 118, referencedCount: 46,
    targetCount: 534, testOnly: 5, zeroRef: 1,
    endpointCount: 94, apiReferenced: 74, unreferenced: 20,
    scannedExports: 1364, deadExports: 3,
    classScannedMethods: 129, classZeroRef: 0,
    clientScannedExports: 339, clientDeadExports: 8,
  },
  retireRows: [
    { gap_id: 'GAP-02', area: 'policy', evidence: '判据文件 server/tests/policy-empty-spin-gate.test.ts 覆盖 area=policy' },
    { gap_id: 'GAP-04', area: 'iteration', evidence: '判据文件 server/tests/scripts/deferred-queue.test.ts 覆盖 area=iteration' },
  ],
  evidence: { filesExist: 4, testsPassed: 27, testsTotal: 27 },
};

describe('H2 能力账本真扫与核销证据复核 · 判据先行', () => {
  it('只读派生：绝不自动改写 CAPABILITY-LEDGER.md / gaps.jsonl', () => {
    const r = buildH2Report(ctx);
    expect(r.writes).toEqual([]);
    expect(r.text).toContain('待人工确认');
  });

  it('真扫计数可复算（工具/路由/端点/死导出）', () => {
    const r = buildH2Report(ctx);
    expect(r.text).toContain('30');
    expect(r.text).toContain('24/24');
    expect(r.text).toContain('20');
    expect(r.driftDays).toBe(9);
    expect(r.text).toContain('npm run ledger:scan -- --json');
  });

  it('每条核销候选逐条带证据成立结论，测试定向全绿才判成立', () => {
    const r = buildH2Report(ctx);
    expect(r.verdicts.length).toBe(2);
    expect(r.verdicts.every((v) => v.ok && v.evidence.length > 0)).toBe(true);
    expect(r.text).toContain('GAP-02');
    expect(r.text).toContain('证据成立');
  });

  it('定向未全绿或判据缺失时，不得判证据成立', () => {
    const r = buildH2Report({ ...ctx, evidence: { filesExist: 3, testsPassed: 26, testsTotal: 27 } });
    expect(r.verdicts.every((v) => !v.ok)).toBe(true);
    expect(r.text).toContain('证据不足');
  });

  it('同输入复算两次逐字节一致', () => {
    expect(buildH2Report(ctx).text).toBe(buildH2Report(ctx).text);
  });
});
