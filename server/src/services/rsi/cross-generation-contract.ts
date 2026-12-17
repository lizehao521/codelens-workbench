/**
 * Judge：定义跨代改进判决的身份、证据等级与稳定指纹契约，
 * 复用既有规则版本和迭代哈希，确保只有同代际记录可以比较。
 *
 * 类型层见 ./cross-generation-contract.types.js（本模块原样 re-export）。
 */

import { createHash } from 'node:crypto';
import {
  CROSS_GENERATION_CONTRACT_VERSION,
  EVIDENCE_LEVELS,
  CrossGenerationContractError,
} from './cross-generation-contract.types.js';
import type {
  CrossGenerationContractErrorCode,
  EvidenceLevel,
  EvidenceTransitionResult,
  GenerationEvidence,
  GenerationIdentity,
  GenerationIdentityInput,
  MetricDefinition,
  EnvironmentIdentity,
  TestDiscoveryIdentity,
} from './cross-generation-contract.types.js';

export * from './cross-generation-contract.types.js';

const SENSITIVE_FIELD = /(?:api[_-]?key|authorization|cookie|credential|password|secret|token)/i;
const STABLE_METRIC_ID = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/;

function requiredText(value: string, field: string): string {
  const normalized = value.trim();
  if (normalized.length === 0) {
    throw new CrossGenerationContractError(
      'EMPTY_IDENTITY_FIELD',
      `${field} 必须是非空字符串`,
    );
  }
  return normalized;
}

function canonicalize(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortValue);
  }
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right));
    return Object.fromEntries(entries.map(([key, entry]) => [key, sortValue(entry)]));
  }
  return value;
}

function fingerprint(value: unknown): string {
  return createHash('sha256').update(canonicalize(value), 'utf8').digest('hex');
}

function assertSafeEnvironmentKey(key: string): void {
  if (SENSITIVE_FIELD.test(key)) {
    throw new CrossGenerationContractError(
      'SENSITIVE_ENVIRONMENT_FIELD',
      `环境身份字段 ${key} 可能包含密钥，只允许固定版本标识`,
    );
  }
}

function normalizeTests(identity: TestDiscoveryIdentity): TestDiscoveryIdentity & { fingerprint: string } {
  const configHash = requiredText(identity.configHash, 'tests.configHash');
  const tests = identity.tests.map((test) => requiredText(test, 'tests.tests[]'));
  const uniqueTests = [...new Set(tests)].sort((left, right) => left.localeCompare(right));
  if (uniqueTests.length !== tests.length) {
    throw new CrossGenerationContractError(
      'DUPLICATE_TEST_ID',
      '测试发现集合包含重复或仅空白不同的测试 ID',
    );
  }
  return {
    configHash,
    tests: uniqueTests,
    fingerprint: fingerprint({ configHash, tests: uniqueTests }),
  };
}

function normalizeMetrics(metrics: readonly MetricDefinition[]): readonly MetricDefinition[] {
  const normalized = metrics.map((metric) => {
    const id = requiredText(metric.id, 'metrics[].id');
    if (!STABLE_METRIC_ID.test(id)) {
      throw new CrossGenerationContractError(
        'UNSTABLE_METRIC_ID',
        `指标 ID ${id} 不符合稳定标识格式`,
      );
    }
    return {
      id,
      definitionVersion: requiredText(metric.definitionVersion, `metrics.${id}.definitionVersion`),
      direction: metric.direction,
      unit: requiredText(metric.unit, `metrics.${id}.unit`),
    };
  });
  const ids = new Set(normalized.map((metric) => metric.id));
  if (ids.size !== normalized.length) {
    throw new CrossGenerationContractError(
      'DUPLICATE_METRIC_ID',
      '指标定义包含重复 ID',
    );
  }
  return normalized.sort((left, right) => left.id.localeCompare(right.id));
}

function normalizeEnvironment(identity: EnvironmentIdentity): EnvironmentIdentity {
  for (const key of Object.keys(identity)) {
    assertSafeEnvironmentKey(key);
  }
  return {
    runtime: requiredText(identity.runtime, 'environment.runtime'),
    platform: requiredText(identity.platform, 'environment.platform'),
    architecture: requiredText(identity.architecture, 'environment.architecture'),
    dependencyLockHash: requiredText(
      identity.dependencyLockHash,
      'environment.dependencyLockHash',
    ),
    testRunnerVersion: requiredText(
      identity.testRunnerVersion,
      'environment.testRunnerVersion',
    ),
  };
}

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
