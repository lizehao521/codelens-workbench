/**
 * Judge：定义跨代改进判决的身份、证据等级与稳定指纹契约，
 * 复用既有规则版本和迭代哈希，确保只有同代际记录可以比较。
 *
 * 类型层见 ./cross-generation-contract.types.js（本模块原样 re-export）；
 * 身份规范化层（必填文本 / 稳定 ID / direction 值域 / 指纹）见
 * ./cross-generation-contract.identity.js。
 */

import {
  CROSS_GENERATION_CONTRACT_VERSION,
  EVIDENCE_LEVELS,
  CrossGenerationContractError,
} from './cross-generation-contract.types.js';
import {
  fingerprint,
  normalizeEnvironment,
  normalizeMetrics,
  normalizeTests,
  requiredText,
} from './cross-generation-contract.identity.js';
import type {
  EvidenceLevel,
  EvidenceTransitionResult,
  GenerationEvidence,
  GenerationIdentity,
  GenerationIdentityInput,
} from './cross-generation-contract.types.js';

export * from './cross-generation-contract.types.js';

export function createGenerationIdentity(
  input: GenerationIdentityInput,
): GenerationIdentity {
  if (input.code === undefined || input.code === null) {
    throw new CrossGenerationContractError(
      'EMPTY_IDENTITY_FIELD',
      'Generation identity requires code',
    );
  }
  const code = {
    revision: requiredText(input.code.revision, 'code.revision'),
    sourceTreeHash: requiredText(input.code.sourceTreeHash, 'code.sourceTreeHash'),
  };
  const tests = normalizeTests(input.tests);
  const metrics = normalizeMetrics(input.metrics);
  const environment = normalizeEnvironment(input.environment);
  const metricsFingerprint = fingerprint(metrics);
  const environmentFingerprint = fingerprint(environment);
  const identityFingerprint = fingerprint({
    contractVersion: CROSS_GENERATION_CONTRACT_VERSION,
    code,
    testsFingerprint: tests.fingerprint,
    metricsFingerprint,
    environmentFingerprint,
  });
  return {
    contractVersion: CROSS_GENERATION_CONTRACT_VERSION,
    code,
    tests,
    metrics,
    environment,
    metricsFingerprint,
    environmentFingerprint,
    fingerprint: identityFingerprint,
  };
}

export function evidenceLevelIndex(level: EvidenceLevel): number {
  const index = EVIDENCE_LEVELS.indexOf(level);
  if (index < 0) {
    throw new CrossGenerationContractError(
      'INVALID_EVIDENCE_LEVEL',
      `未知证据等级 ${String(level)}`,
    );
  }
  return index;
}

export function evaluateEvidenceTransition(
  from: EvidenceLevel,
  to: EvidenceLevel,
): EvidenceTransitionResult {
  const fromIndex = evidenceLevelIndex(from);
  const toIndex = evidenceLevelIndex(to);
  if (toIndex < fromIndex) {
    return { ok: false, from, to, errorCode: 'EVIDENCE_REGRESSION' };
  }
  if (toIndex > fromIndex + 1) {
    return { ok: false, from, to, errorCode: 'EVIDENCE_LEVEL_SKIPPED' };
  }
  return { ok: true, from, to };
}

export function assertEvidenceTransition(
  from: EvidenceLevel,
  to: EvidenceLevel,
): void {
  const result = evaluateEvidenceTransition(from, to);
  if (!result.ok) {
    throw new CrossGenerationContractError(
      result.errorCode ?? 'INVALID_EVIDENCE_LEVEL',
      `证据等级不得从 ${from} 直接变为 ${to}`,
    );
  }
}

/** 证据产物最小长度：低于此值一律视为占位/伪造串（如 "abc"）。 */
const MIN_EVIDENCE_ARTIFACT_LEN = 8;
/** 真密码学哈希：sha1(40)/sha256(64) 十六进制。 */
const HEX_HASH_RE = /^[0-9a-f]{40,64}$/i;
/** 可追溯文件引用：含路径分隔符、仅安全字符（bridge 用 ledger 路径作 landedFilesHash）。 */
// 首字符允许 / 或 \ ，以兼容绝对路径（bridge 传的 ledgerPath 多为绝对路径）
const TRACEABLE_PATH_RE = /^[\w/\\][\w./\\:-]*[\\/][\w./\\:-]+$/;
/** shell 元字符：命令字段绝不允许出现，否则是可注入的任意字符串。 */
const SHELL_META_RE = /[;&|`$<>\\{}\n\r\t]/;
/** 允许作为验证命令首 token 的测试运行器白名单。 */
const TEST_RUNNER_RE = /^(?:npm|npx|yarn|pnpm|bun|node|tsx|vitest|jest|mocha|pytest|python3?|go|cargo|make)(?:\s|$)/i;

function evidenceArtifactError(level: EvidenceLevel, artifact: string, why: string): never {
  throw new CrossGenerationContractError(
    'EVIDENCE_ARTIFACT_MISSING',
    `${level} 的 ${artifact} 不是合法证据产物：${why}`,
  );
}

/**
 * 哈希类证据：必须是真哈希（40/64 hex）或可回查的文件路径引用。
 * 仅校验非空会让 "abc" 也能把等级抬到 runtime_verified（H 级伪造缺陷）。
 */
function validateEvidenceHash(value: unknown, level: EvidenceLevel, artifact: string): void {
  if (typeof value !== 'string') evidenceArtifactError(level, artifact, '必须是字符串');
  const v = value.trim();
  if (v.length < MIN_EVIDENCE_ARTIFACT_LEN) {
    evidenceArtifactError(level, artifact, `长度 ${v.length} < ${MIN_EVIDENCE_ARTIFACT_LEN}`);
  }
  if (!HEX_HASH_RE.test(v) && !TRACEABLE_PATH_RE.test(v)) {
    evidenceArtifactError(level, artifact, '既不是 hex 哈希，也不是可追溯文件路径');
  }
}

/** 命令类证据：首 token 必须是已知测试运行器，且不含 shell 元字符。 */
function validateEvidenceCommand(value: unknown, level: EvidenceLevel, artifact: string): void {
  if (typeof value !== 'string') evidenceArtifactError(level, artifact, '必须是字符串');
  const v = value.trim();
  if (v.length < MIN_EVIDENCE_ARTIFACT_LEN) {
    evidenceArtifactError(level, artifact, `长度 ${v.length} < ${MIN_EVIDENCE_ARTIFACT_LEN}`);
  }
  if (SHELL_META_RE.test(v)) evidenceArtifactError(level, artifact, '含 shell 元字符');
  if (!TEST_RUNNER_RE.test(v)) {
    evidenceArtifactError(level, artifact, '首个 token 不在测试运行器白名单内');
  }
}

export function validateEvidence(evidence: GenerationEvidence): void {
  evidenceLevelIndex(evidence.level);
  const requiredArtifact: Partial<Record<EvidenceLevel, keyof GenerationEvidence>> = {
    landed: 'landedFilesHash',
    targeted_passed: 'targetedTestCommand',
    full_suite_passed: 'fullSuiteCommand',
    runtime_verified: 'runtimeEvidenceHash',
  };
  const artifact = requiredArtifact[evidence.level];
  if (artifact === undefined) return; // designed 无需执行证据

  const value = evidence[artifact];
  // FIX(H)：按产物类型做格式校验，拒绝任意非空字符串伪造高等级证据。
  // 无法回查真实文件时，至少保证形态是「真哈希 / 可追溯路径 / 白名单命令」。
  if (artifact === 'landedFilesHash' || artifact === 'runtimeEvidenceHash') {
    validateEvidenceHash(value, evidence.level, artifact);
  } else {
    validateEvidenceCommand(value, evidence.level, artifact);
  }
}

export function compareGenerationIdentity(
  previous: GenerationIdentity,
  current: GenerationIdentity,
): readonly string[] {
  const changes: string[] = [];
  if (previous.code.revision !== current.code.revision) changes.push('code.revision');
  if (previous.code.sourceTreeHash !== current.code.sourceTreeHash) {
    changes.push('code.sourceTreeHash');
  }
  if (previous.tests.fingerprint !== current.tests.fingerprint) {
    changes.push('tests.discovery');
  }
  if (previous.metricsFingerprint !== current.metricsFingerprint) {
    changes.push('metrics.definition');
  }
  if (previous.environmentFingerprint !== current.environmentFingerprint) {
    changes.push('environment.version');
  }
  return changes;
}
