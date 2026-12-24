/**
 * 跨代契约：身份规范化层（文本必填、稳定指标 ID、direction 值域、环境键脱敏、指纹）。
 * 从 cross-generation-contract.ts 拆出（结构棘轮 ≤300 行）；主模块 import 后使用。
 *
 * 拆出理由：R1-L3 要在指纹之前锁死 direction 值域，而 contract.ts 已贴 300 行上限；
 * 按仓库既有「按职责拆模块 + 主模块 re-export」惯例下沉，不抬高 file-size ceiling。
 */

import { createHash } from 'node:crypto';
import { CrossGenerationContractError } from './cross-generation-contract.types.js';
import type {
  EnvironmentIdentity,
  MetricDefinition,
  MetricDirection,
  TestDiscoveryIdentity,
} from './cross-generation-contract.types.js';

const SENSITIVE_FIELD = /(?:api[_-]?key|authorization|cookie|credential|password|secret|token)/i;
const STABLE_METRIC_ID = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/;

export function requiredText(value: string, field: string): string {
  const normalized = value.trim();
  if (normalized.length === 0) {
    throw new CrossGenerationContractError(
      'EMPTY_IDENTITY_FIELD',
      `${field} 必须是非空字符串`,
    );
  }
  return normalized;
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

export function fingerprint(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(sortValue(value)), 'utf8')
    .digest('hex');
}

function assertSafeEnvironmentKey(key: string): void {
  if (SENSITIVE_FIELD.test(key)) {
    throw new CrossGenerationContractError(
      'SENSITIVE_ENVIRONMENT_FIELD',
      `环境身份字段 ${key} 可能包含密钥，只允许固定版本标识`,
    );
  }
}

export function normalizeTests(
  identity: TestDiscoveryIdentity,
): TestDiscoveryIdentity & { fingerprint: string } {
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

/**
 * 锁死指标方向值域（R1-L3）：非法方向不得进入指纹，否则同一份定义会在
 * 「身份/指纹闸」过关、在「判决闸」被判非法，指纹为非法定义签发合法代际身份。
 */
function normalizeMetricDirection(direction: unknown, id: string): MetricDirection {
  if (direction !== 'higher_is_better' && direction !== 'lower_is_better') {
    throw new CrossGenerationContractError(
      'INVALID_METRIC_DIRECTION',
      `指标 ${id} 的 direction 必须是 higher_is_better 或 lower_is_better`,
    );
  }
  return direction;
}

export function normalizeMetrics(
  metrics: readonly MetricDefinition[],
): readonly MetricDefinition[] {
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
      direction: normalizeMetricDirection(metric.direction, id),
      unit: requiredText(metric.unit, `metrics.${id}.unit`),
    };
  });
  const ids = new Set(normalized.map((metric) => metric.id));
  if (ids.size !== normalized.length) {
    throw new CrossGenerationContractError('DUPLICATE_METRIC_ID', '指标定义包含重复 ID');
  }
  return normalized.sort((left, right) => left.id.localeCompare(right.id));
}

export function normalizeEnvironment(identity: EnvironmentIdentity): EnvironmentIdentity {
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
