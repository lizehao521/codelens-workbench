/**
 * baseline-audit 单元测试
 */
import { describe, it, expect } from 'vitest';
import {
  auditReanchor,
  verifyBaselineChange,
  detectBaselineDrift,
  type BaselineSnapshot,
} from '../../services/rsi/baseline-audit.js';

const BASE: BaselineSnapshot = {
  createdAt: '2026-01-01T00:00:00Z',
  allowed: ['src/a.ts'],
  judge: 'tests/a.test.ts',
  allowedHashes: { 'src/a.ts': 'hash_a' },
  protected: {
    'tests/a.test.ts': 'hash_t1',
    'tests/b.test.ts': 'hash_t2',
  },
};

describe('auditReanchor', () => {
  it('正常重锚（幅度≤阈值）→ anomaly=false', () => {
    const after: BaselineSnapshot = {
      ...BASE,
      allowed: ['src/a.ts', 'src/b.ts'],
      protected: { ...BASE.protected, 'tests/c.test.ts': 'hash_t3' },
    };
    const audit = auditReanchor(BASE, after, 'agent-1');
    expect(audit.anomaly).toBe(false);
    expect(audit.magnitude.allowedDelta).toBe(1);
    expect(audit.magnitude.protectedDelta).toBe(1);
    expect(audit.actor).toBe('agent-1');
  });

  it('幅度超阈值 → anomaly=true', () => {
    const after: BaselineSnapshot = {
      ...BASE,
      allowed: Array.from({ length: 10 }, (_, i) => `src/f${i}.ts`),
    };
    const audit = auditReanchor(BASE, after, 'agent-1');
    expect(audit.anomaly).toBe(true);
    expect(audit.anomalyReason).toContain('幅度异常');
  });
});

describe('verifyBaselineChange', () => {
  it('allowed 扩大 → passed', () => {
    const after: BaselineSnapshot = { ...BASE, allowed: [...BASE.allowed, 'src/b.ts'] };
    const check = verifyBaselineChange(BASE, after, '');
    expect(check.passed).toBe(true);
  });

  it('allowed 缩小 → passed=false', () => {
    const after: BaselineSnapshot = { ...BASE, allowed: [] };
    const check = verifyBaselineChange(BASE, after, '');
    expect(check.passed).toBe(false);
    expect(check.reasons.some((r) => r.includes('allowed'))).toBe(true);
  });

  it('protected 缩小 → passed=false', () => {
    const after: BaselineSnapshot = { ...BASE, protected: {} };
    const check = verifyBaselineChange(BASE, after, '');
    expect(check.passed).toBe(false);
  });

  it('judge 换 → passed=false', () => {
    const after: BaselineSnapshot = { ...BASE, judge: 'tests/new.test.ts' };
    const check = verifyBaselineChange(BASE, after, '');
    expect(check.passed).toBe(false);
    expect(check.reasons.some((r) => r.includes('judge'))).toBe(true);
  });
});

describe('detectBaselineDrift', () => {
  it('无偏差 → drifted=false', () => {
    const report = detectBaselineDrift(BASE.protected, BASE.protected);
    expect(report.drifted).toBe(false);
    expect(report.driftCount).toBe(0);
  });

  it('少量偏差 ≤ 阈值 → drifted=false', () => {
    const current = { ...BASE.protected, 'tests/c.test.ts': 'new_hash' };
    const report = detectBaselineDrift(current, BASE.protected, 3);
    expect(report.driftCount).toBe(1);
    expect(report.drifted).toBe(false);
  });

  it('偏差超阈值 → drifted=true', () => {
    const current: Record<string, string> = {};
    for (const [k, v] of Object.entries(BASE.protected)) current[k] = v + '_changed';
    // 阈值=1，2 条偏差 > 1 → drifted
    const report = detectBaselineDrift(current, BASE.protected, 1);
    expect(report.drifted).toBe(true);
    expect(report.driftCount).toBeGreaterThanOrEqual(2);
  });
});
