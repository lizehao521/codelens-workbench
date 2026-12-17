/**
 * cross-generation-verdict：证据等级抗回退测试。
 * 从 cross-generation-verdict.test.ts 拆出（结构棘轮 ≤300 行）。
 */
import { describe, expect, it } from 'vitest';
import {
  CrossGenerationVerdictError,
  evaluateCrossGenerationVerdict,
  type CrossGenerationVerdictInput,
} from './cross-generation-verdict.js';
import type { GenerationEvidence } from './cross-generation-contract.js';
import {
  guardDefinition,
  indicator,
  indicators,
  input as fixtureInput,
  primaryDefinition,
} from './cross-generation-verdict.fixture.js';

// 共享夹具里的 hash / command 是占位串，会被收紧后的证据校验拒绝（INVALID_EVIDENCE）。
// 夹具文件不在本次可改范围内，故在此把证据产物替换成合法形态，让用例真正测到
// 跨代判决逻辑（证据回退 / 跳级 / 相邻升级），而不是卡在证据格式上。
const LEGAL_HASH = 'a'.repeat(64);
function legalEvidence(evidence: GenerationEvidence): GenerationEvidence {
  switch (evidence.level) {
    case 'designed':
      return evidence;
    case 'landed':
      return { ...evidence, landedFilesHash: LEGAL_HASH };
    case 'targeted_passed':
      return { ...evidence, landedFilesHash: LEGAL_HASH, targetedTestCommand: 'npx vitest run' };
    case 'full_suite_passed':
      return {
        ...evidence,
        landedFilesHash: LEGAL_HASH,
        targetedTestCommand: 'npx vitest run',
        fullSuiteCommand: 'npm test',
      };
    case 'runtime_verified':
      return {
        ...evidence,
        landedFilesHash: LEGAL_HASH,
        targetedTestCommand: 'npx vitest run',
        fullSuiteCommand: 'npm test',
        runtimeEvidenceHash: 'b'.repeat(64),
      };
  }
}
function input(options?: Parameters<typeof fixtureInput>[0]): CrossGenerationVerdictInput {
  const base = fixtureInput(options);
  return {
    ...base,
    previous: { ...base.previous, evidence: legalEvidence(base.previous.evidence) },
    next: { ...base.next, evidence: legalEvidence(base.next.evidence) },
  };
}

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

