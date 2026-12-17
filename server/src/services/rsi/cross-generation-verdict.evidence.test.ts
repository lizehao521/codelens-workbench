/**
 * cross-generation-verdict：证据等级抗回退测试。
 * 从 cross-generation-verdict.test.ts 拆出（结构棘轮 ≤300 行）。
 */
import { describe, expect, it } from 'vitest';
import {
  CrossGenerationVerdictError,
  evaluateCrossGenerationVerdict,
} from './cross-generation-verdict.js';
import {
  guardDefinition,
  indicator,
  indicators,
  input,
  primaryDefinition,
} from './cross-generation-verdict.fixture.js';

describe('cross-generation evidence anti-regression', () => {
  // FIX(M-3): 非法证据转移的契约从 throw 改为返回 refused 数据（调用方无需额外 try/catch）。
  it('refuses evidence regression from full_suite_passed to designed', () => {
    const verdict = evaluateCrossGenerationVerdict(
      input({ previousLevel: 'full_suite_passed', nextLevel: 'designed' }),
    );
    expect(verdict.verdict).toBe('refused');
    expect(verdict.errorCode).toBe('EVIDENCE_REGRESSION');
  });

  it('refuses skipped evidence levels even when the primary improves', () => {
    const verdict = evaluateCrossGenerationVerdict(
      input({ previousLevel: 'designed', nextLevel: 'targeted_passed' }),
    );
    expect(verdict.verdict).toBe('refused');
    expect(verdict.errorCode).toBe('EVIDENCE_LEVEL_SKIPPED');
  });

  it('uses the shared evidence transition contract for adjacent upgrades', () => {
    const verdict = evaluateCrossGenerationVerdict(
      input({ previousLevel: 'targeted_passed', nextLevel: 'full_suite_passed' }),
    );
    expect(verdict.verdict).toBe('improved');
    expect(verdict.evidenceTransition).toMatchObject({ fromIndex: 2, toIndex: 3, ok: true });
  });

  it('rejects non-finite metrics and duplicate guards fail-closed', () => {
    expect(() =>
      evaluateCrossGenerationVerdict(
        input({ previousIndicators: indicators(Number.NaN) }),
      ),
    ).toThrowError(CrossGenerationVerdictError);
    expect(() =>
      evaluateCrossGenerationVerdict(
        input({
          previousIndicators: {
            primary: indicator(primaryDefinition, 0.9),
            guards: [indicator(guardDefinition, 1), indicator(guardDefinition, 1)],
          },
        }),
      ),
    ).toThrowError(expect.objectContaining({ code: 'DUPLICATE_GUARD' }));
  });
});

