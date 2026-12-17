/**
 * baseline-audit 单元测试
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  auditReanchor,
  verifyBaselineChange,
  detectBaselineDrift,
  runBaselineDriftCheck,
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

describe('runBaselineDriftCheck · 落盘真实口径', () => {
  const TEMP = fileURLToPath(new URL('../../../.temp', import.meta.url));
  const SANDBOX = path.join(TEMP, 'baseline-drift-sandbox');

  const sha = (text: string): string => createHash('sha256').update(text).digest('hex');
  const write = (rel: string, text: string): void => {
    const abs = path.join(SANDBOX, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, text, 'utf8');
  };

  beforeEach(() => {
    rmSync(SANDBOX, { recursive: true, force: true });
    mkdirSync(SANDBOX, { recursive: true });
  });
  afterEach(() => {
    rmSync(SANDBOX, { recursive: true, force: true });
  });

  it('3 protected + 5 allowed 全未改动 → drifted=false（allowed 不摊进口径）', () => {
    const protectedFiles = ['tests/a.test.ts', 'tests/b.test.ts', 'src/judge.ts'];
    const allowedFiles = ['src/t1.ts', 'src/t2.ts', 'src/t3.ts', 'src/t4.ts', 'src/t5.ts'];
    const protectedHashes: Record<string, string> = {};
    for (const f of protectedFiles) {
      const content = `protected content of ${f}`;
      write(f, content);
      protectedHashes[f] = sha(content);
    }
    const allowedHashes: Record<string, string> = {};
    for (const f of allowedFiles) {
      const content = `allowed content of ${f}`;
      write(f, content);
      allowedHashes[f] = sha(content);
    }
    const baseline: BaselineSnapshot = {
      createdAt: '2026-01-01T00:00:00Z',
      allowed: allowedFiles,
      judge: 'tests/a.test.ts',
      allowedHashes,
      protected: protectedHashes,
    };

    const result = runBaselineDriftCheck(baseline, SANDBOX, 3);

    // 旧口径会把 5 个 allowed 文件并入 currentHashes，全部记成「基线无此文件」→ driftCount=5 → drifted=true。
    expect(result.report.drifted).toBe(false);
    expect(result.report.driftCount).toBe(0);
  });

  it('protected 有改动 → 仍按 protected 口径报警（allowed 不遮蔽）', () => {
    const protectedFiles = ['t1.test.ts', 't2.test.ts', 't3.test.ts', 't4.test.ts', 't5.test.ts'];
    const allowedFiles = ['src/ok.ts'];
    const protectedHashes: Record<string, string> = {};
    for (const f of protectedFiles) {
      write(f, `original ${f}`);
      protectedHashes[f] = sha(`original ${f}`);
    }
    write(allowedFiles[0]!, 'allowed untouched');
    const baseline: BaselineSnapshot = {
      createdAt: '2026-01-01T00:00:00Z',
      allowed: allowedFiles,
      judge: 't1.test.ts',
      allowedHashes: { 'src/ok.ts': sha('allowed untouched') },
      protected: protectedHashes,
    };
    // 改 4 个 protected 文件，阈值 3 → 应报警。
    for (const f of protectedFiles.slice(0, 4)) write(f, `changed ${f}`);

    const result = runBaselineDriftCheck(baseline, SANDBOX, 3);

    expect(result.report.drifted).toBe(true);
    expect(result.report.driftCount).toBe(4);
  });
});
