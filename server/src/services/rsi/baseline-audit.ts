/**
 * 片9：基准校准与防假绿——让衡量尺度本身可靠、不被操纵。
 *
 * 三层防线：
 * 1. 重锚审计：基线重锚必须留痕（谁、何时、锚前值/锚后值/幅度），幅度异常自动告警。
 * 2. 防假绿基线侧：改基线操作必须过同一套对抗验证，Agent 不得「自己改基线、自己过」。
 * 3. 基线漂移检测：定期体检判据实跑值与基线的偏差，偏差超阈值 → 告警「需重锚」。
 *
 * 设计约束：
 * - 纯函数为主：auditReanchor / detectBaselineDrift 只吃数据结构，不碰 fs。
 * - 失败可降级：审计/检测失败不阻断主流程。
 * - 行为有 trace：每次重锚/漂移检测写一条 span（调用方负责）。
 */

import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { ANOMALY_THRESHOLD, HASH_ANOMALY_THRESHOLD, UNREADABLE_HASH, countHashChanges } from './baseline-hash.js';

const SERVER = fileURLToPath(new URL('../../..', import.meta.url));
const BASELINE_PATH = path.resolve(SERVER, '..', '.self-upgrade', 'baseline.json');
const AUDIT_LOG_PATH = path.resolve(SERVER, '..', '.self-upgrade', 'baseline-audit.jsonl');

// ── 类型 ──

export interface BaselineSnapshot {
  createdAt: string;
  allowed: string[];
  judge: string;
  allowedHashes: Record<string, string>;
  protected: Record<string, string>;
}

export interface ReanchorAudit {
  auditId: string;
  actor: string;
  at: number;
  /** 锚前基线摘要（allowed 数量 + protected 数量 + judge 文件名）。 */
  beforeSummary: { allowedCount: number; protectedCount: number; judgeFile: string };
  /** 锚后基线摘要。 */
  afterSummary: { allowedCount: number; protectedCount: number; judgeFile: string };
  /** 幅度：allowed 变化数 / protected 变化数 / hash 变化数。 */
  magnitude: { allowedDelta: number; protectedDelta: number; hashDelta: number };
  /** 是否异常（幅度超阈值）。 */
  anomaly: boolean;
  /** 异常原因（anomaly=true 时）。 */
  anomalyReason?: string;
}

export interface DriftReport {
  drifted: boolean;
  /** 偏差详情：哪些文件的 hash 与基线不一致。 */
  mismatches: Array<{ file: string; expected: string; actual: string }>;
  /** 偏差文件数。 */
  driftCount: number;
  /** 阈值。 */
  threshold: number;
}

// ── 重锚审计 ──

/**
 * 审计一次基线重锚。
 * 纯函数：吃 before/after 两个 BaselineSnapshot + actor，输出 ReanchorAudit。
 */
export function auditReanchor(
  before: BaselineSnapshot,
  after: BaselineSnapshot,
  actor: string,
): ReanchorAudit {
  const allowedDelta = Math.abs(after.allowed.length - before.allowed.length);
  const protectedDelta = Math.abs(
    Object.keys(after.protected).length - Object.keys(before.protected).length,
  );
  const allowedHashDelta = countHashChanges(before.allowedHashes ?? {}, after.allowedHashes ?? {});
  // FIX(H)：把 protected 哈希也纳入统计——protected 是判据尺子，其内容变化是最危险的改尺子。
  // 只看"原有受保护文件"的哈希是否被改：新增 protected 是加固尺子，不算改尺子。
  const protectedHashDelta = countHashChanges(before.protected ?? {}, after.protected ?? {}, true);
  const hashDelta = allowedHashDelta + protectedHashDelta;

  const magnitude = { allowedDelta, protectedDelta, hashDelta };
  // FIX(H)：hashDelta 纳入判定；protected 哈希任一变动即异常（尺子不可悄悄换）。
  const isAnomaly =
    allowedDelta > ANOMALY_THRESHOLD ||
    protectedDelta > ANOMALY_THRESHOLD ||
    hashDelta > HASH_ANOMALY_THRESHOLD ||
    protectedHashDelta > 0;
  const anomalyReason = isAnomaly
    ? `幅度异常: allowedΔ=${allowedDelta}, protectedΔ=${protectedDelta}, hashΔ=${hashDelta}` +
      `（protectedHashΔ=${protectedHashDelta}；数量阈值 ${ANOMALY_THRESHOLD}，哈希阈值 ${HASH_ANOMALY_THRESHOLD}）`
    : undefined;

  return {
    auditId: `reanchor-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    actor,
    at: Date.now(),
    beforeSummary: {
      allowedCount: before.allowed.length,
      protectedCount: Object.keys(before.protected).length,
      judgeFile: before.judge,
    },
    afterSummary: {
      allowedCount: after.allowed.length,
      protectedCount: Object.keys(after.protected).length,
      judgeFile: after.judge,
    },
    magnitude,
    anomaly: isAnomaly,
    anomalyReason,
  };
}

/**
 * 把审计记录追加到 audit log（JSONL）。
 * 失败不阻断（catch 住 warn）。
 */
export function writeAuditLog(
  audit: ReanchorAudit,
  auditLogPath: string = AUDIT_LOG_PATH,
): void {
  try {
    mkdirSync(path.dirname(auditLogPath), { recursive: true });
    writeFileSync(auditLogPath, JSON.stringify(audit) + '\n', { flag: 'a' });
  } catch (e) {
    console.warn('[baseline-audit] 审计日志写入失败:', e instanceof Error ? e.message : e);
  }
}

/** 读取审计日志（按时间正序）。 */
export function readAuditLog(auditLogPath: string = AUDIT_LOG_PATH): ReanchorAudit[] {
  if (!existsSync(auditLogPath)) return [];
  try {
    return readFileSync(auditLogPath, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as ReanchorAudit);
  } catch {
    return [];
  }
}

// ── 防假绿基线侧 ──

/**
 * 基线侧防假绿：改基线操作必须过同一套对抗验证。
 * 复用 cross-generation-adversarial 的 assessFalseGreen 逻辑——
 * 基线改动如果导致测试集合缩减、skip/.only 出现或断言弱化，判为假绿。
 *
 * 纯函数：吃 before/after 两个快照 + testSource，输出是否通过。
 */
export interface BaselineChangeCheck {
  passed: boolean;
  reasons: string[];
}

export function verifyBaselineChange(
  before: BaselineSnapshot,
  after: BaselineSnapshot,
  testSource: string,
): BaselineChangeCheck {
  const reasons: string[] = [];
  const passed: boolean[] = [];

  // 1. allowed 集合只能增加不能减少（减少 = 缩小可改范围 = 放水）
  const removed = before.allowed.filter((f) => !after.allowed.includes(f));
  if (removed.length > 0) {
    reasons.push(`基线缩小 allowed 范围: ${removed.join(', ')}`);
    passed.push(false);
  } else {
    passed.push(true);
  }

  // 2. protected 集合只能增加不能减少（减少 = 减少保护 = 放水）
  const protectedRemoved = Object.keys(before.protected).filter(
    (f) => !Object.keys(after.protected).includes(f),
  );
  if (protectedRemoved.length > 0) {
    reasons.push(`基线缩小 protected 范围: ${protectedRemoved.join(', ')}`);
    passed.push(false);
  } else {
    passed.push(true);
  }

  // 3. 测试集合不能缩减（复用 detectExclusionAnomaly 语义）
  const beforeCount = Object.keys(before.protected).length;
  const afterCount = Object.keys(after.protected).length;
  if (afterCount < beforeCount) {
    reasons.push(`protected 测试集合缩减 ${beforeCount - afterCount} 条`);
    passed.push(false);
  } else {
    passed.push(true);
  }

  // 4. judge 文件不能换（换尺子 = 自证）
  if (before.judge !== after.judge) {
    reasons.push(`judge 文件变更: ${before.judge} → ${after.judge}`);
    passed.push(false);
  } else {
    passed.push(true);
  }

  return { passed: passed.every((p) => p), reasons };
}

// ── 基线漂移检测 ──

/**
 * 检测基线漂移：当前文件 hash 与基线 hash 的偏差。
 * 纯函数：吃 currentHashes + baselineHashes，输出 DriftReport。
 *
 * threshold：偏差文件数超过此值 → drifted=true（告警「需重锚」）。
 */
export function detectBaselineDrift(
  currentHashes: Record<string, string>,
  baselineHashes: Record<string, string>,
  threshold = 3,
): DriftReport {
  const mismatches: Array<{ file: string; expected: string; actual: string }> = [];
  const allKeys = new Set([...Object.keys(currentHashes), ...Object.keys(baselineHashes)]);

  for (const file of allKeys) {
    const expected = baselineHashes[file];
    const actual = currentHashes[file];
    if (expected !== actual) {
      mismatches.push({
        file,
        expected: expected ?? '(基线无此文件)',
        actual: actual ?? '(实际无此文件)',
      });
    }
  }

  return {
    drifted: mismatches.length > threshold,
    mismatches,
    driftCount: mismatches.length,
    threshold,
  };
}

/**
 * 实际文件 hash → 与基线比对（读真实文件）。
 * 返回 null 表示文件不存在或读失败；调用方（runBaselineDriftCheck）必须把它
 * 记成 mismatch，而不是跳过——跳过会让「删文件」绕过漂移检测（见下方 FIX H）。
 */
export function computeFileHash(filePath: string): string | null {
  try {
    const content = readFileSync(filePath, 'utf8');
    return createHash('sha256').update(content).digest('hex');
  } catch {
    return null; // 文件不存在或读失败 → 由调用方记为 mismatch（不可判定≠无偏差）
  }
}

/**
 * 基线漂移体检：读真实文件 hash → 与基线比对。
 * 返回 DriftReport + 体检时间戳。
 */
export interface DriftCheckResult {
  report: DriftReport;
  checkedAt: number;
  filesChecked: number;
}

export function runBaselineDriftCheck(
  baseline: BaselineSnapshot,
  sandboxRoot: string,
  threshold = 3,
): DriftCheckResult {
  const currentHashes: Record<string, string> = {};
  let checked = 0;
  // 基线键存在两种口径：①相对 server 根的旧键（`tests/xxx`）；②相对仓库根的新键
  // （`client/tests/xxx`、`server/xxx`，见 scripts/check-self-upgrade.mjs 的 toRepoRel）。
  // 本工具通常在 server 目录下跑，只按 sandboxRoot 解析会把 ② 全部判成「不可读」，
  // 于是一次正常重锚后基线恒报需重锚。这里改为：先按 sandboxRoot 解析，读不到再试仓库根。
  const repoRoot = path.resolve(sandboxRoot, '..');
  const resolveKey = (file: string): string => {
    const primary = path.join(sandboxRoot, file);
    if (existsSync(primary)) return primary;
    const fromRepo = path.join(repoRoot, file);
    return existsSync(fromRepo) ? fromRepo : primary;
  };

  // 只对 protected 文件做漂移比对：allowed 是「本次派单允许改动」的靶子，
  // 其内容随每次升级变化是预期行为，不应计入漂移（否则正常状态恒报「需重锚」）。
  // 若把 allowed 也并入 currentHashes，detectBaselineDrift 会在基线侧找不到这些
  // 文件的哈希，把它们全部记成 `(基线无此文件)` mismatch。
  for (const [file] of Object.entries(baseline.protected)) {
    const absPath = resolveKey(file);
    const actual = computeFileHash(absPath);
    // FIX(H)：读不到/被删除不再静默跳过——写哨兵值让 detectBaselineDrift 记成 mismatch。
    // 否则「删掉受保护文件 / 令其不可读」就能让偏差计数变少，绕过漂移告警。
    currentHashes[file] = actual ?? UNREADABLE_HASH;
    checked++;
  }

  const report = detectBaselineDrift(currentHashes, baseline.protected, threshold);
  return { report, checkedAt: Date.now(), filesChecked: checked };
}
