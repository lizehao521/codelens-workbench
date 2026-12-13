// NEW25 R25-01 回归：后端判据文件必须归 D4，不得漏到 D1/D2 被自动迭代改写。
// 背景：D4 原先只覆盖 client 下 *.test.ts(x)，src/ 下 36 个 .test.ts 仅 22 个（rsi）在 D4，
// 其余 14 个落 D1/D2；其中 src/tools/builtin/exec-path.test.ts 落 D1（可全自动）。
import { describe, expect, it } from 'vitest';
import { checkDomain, resolveDomain } from '../../src/services/rsi/change-domain.js';

describe('后端判据归 D4（R25-01）', () => {
  it('src/tools 下的判据文件归 D4，不再落 D1', () => {
    expect(resolveDomain(['src/tools/builtin/exec-path.test.ts'])).toBe('D4');
  });

  it('src/services 下的判据文件归 D4，不再落 D2', () => {
    expect(resolveDomain(['src/services/tools/security-gateway.test.ts'])).toBe('D4');
    expect(resolveDomain(['src/services/agent/loop-budget.test.ts'])).toBe('D4');
  });

  it('D4 判据文件即使人已批准、手动触发也拒绝', () => {
    const r = checkDomain({
      files: ['src/tools/builtin/exec-path.test.ts'],
      trigger: 'manual',
      humanApproved: true,
    });
    expect(r.ok).toBe(false);
    expect(r.domain).toBe('D4');
  });

  it('无人值守触发改后端判据一律拒绝', () => {
    const r = checkDomain({
      files: ['src/services/tools/sandbox-permission.test.ts'],
      trigger: 'schedule',
      humanApproved: false,
    });
    expect(r.ok).toBe(false);
    expect(r.domain).toBe('D4');
  });

  // ── 反向断言：规则不得过宽，非判据文件的分级必须保持原样 ──
  it('反向：src/tools 下非判据文件仍是 D1', () => {
    expect(resolveDomain(['src/tools/builtin/fs-write.tool.ts'])).toBe('D1');
    expect(resolveDomain(['src/tools/builtin/x.tool.ts'])).toBe('D1');
  });

  it('反向：src/services 下非判据文件仍是 D2', () => {
    expect(resolveDomain(['src/services/agent/agent-loop.service.ts'])).toBe('D2');
  });

  it('反向：前端判据既有行为不变', () => {
    expect(resolveDomain(['client/tests/rsi-rules.test.ts'])).toBe('D4');
    expect(resolveDomain(['client/src/lib/rules.test.ts'])).toBe('D4');
    expect(resolveDomain(['client/src/components/agent/RsiIterationGate.tsx'])).toBe('D1');
  });
});
