/**
 * 服务层写点审计行（R12-4 · v2.88.0；R13 · v2.88.1 补落库判据与失败可观测）。
 *
 * 强化哪一维：**Update**（服务层每一次写必须留下可追溯的审计行，写失败也必须可观测，
 * 否则「写了」和「没写」在观测面上无法区分）。
 *
 * 与 `rsi/baseline-audit.ts` 的关系：**架构对齐、实现另立一路** —— 同为追加式单行 JSONL，
 * 但落独立文件（`.self-upgrade/service-audit.jsonl`），因为 ReanchorAudit 的解析器吃不下异种行，
 * 混写会让重锚审计崩。故本文件不 import 它的 `writeAuditLog`。
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER = fileURLToPath(new URL('../../..', import.meta.url));
const DEFAULT_SERVICE_AUDIT_LOG_PATH = path.resolve(
  SERVER,
  '..',
  '.self-upgrade',
  'service-audit.jsonl',
);

/** 内容哈希前 8 位（审计行记变更摘要用）。 */
export function sha8(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 8);
}

// 写失败可观测性：模块级失败计数 + 最近一次错误信息。审计默认不抛、不阻断业务，
// 但上层必须能查到——不再只留一条 stdout warn（改前失败即被吞掉，无任何可查询痕迹）。
let failureCount = 0;
let lastError: string | null = null;

/** 自进程启动以来，服务层审计落盘失败次数。 */
export function getServiceAuditFailures(): number {
  return failureCount;
}

/** 最近一次落盘失败的错误信息；从未失败为 null。 */
export function getLastServiceAuditError(): string | null {
  return lastError;
}

function resolveLogPath(logPath?: string): string {
  return logPath ?? process.env.SERVICE_AUDIT_LOG_PATH ?? DEFAULT_SERVICE_AUDIT_LOG_PATH;
}

/**
 * 服务层内部写点追加式审计（R12-4 · G1/G2/G3/G6/G7 收口）。
 *
 * 架构上对齐 `baseline-audit.ts:118 writeAuditLog` 的追加式单行 JSONL 口径；
 * 实现上另立一路（独立文件），因为 ReanchorAudit 的解析器吃不下异种行，
 * 混写会让重锚审计崩。
 *
 * 写失败不阻断业务（catch 住不抛），但必须可观测：失败计数 +1、stderr 打
 * `[service-audit][FAILED]` 标记、记录最近错误供上层查询；返回 false 表示落盘失败。
 *
 * @param kind    事件类别（与登记表 symbol/audit_at 对应）：
 *                lesson-deposit / propose-stage / mcp-config-save /
 *                rsi-domain-restore / rsi-bridge-evidence
 * @param payload 写点摘要（条目数 / 提案 id / 前后名单与数量 / rel 路径 / 哈希前 8 位等）
 * @param actor   写点触发方（session id / internal / producer 等）
 * @param logPath 可选覆盖审计文件路径（测试注入临时目录用）；缺省读 env
 *                `SERVICE_AUDIT_LOG_PATH`，再缺省用默认运行态路径。
 * @returns true 落盘成功 / false 落盘失败（细节见 getServiceAuditFailures / getLastServiceAuditError）
 */
export function appendServiceAudit(
  kind: string,
  payload: Record<string, unknown>,
  actor: string,
  logPath?: string,
): boolean {
  const record = {
    auditId: `svc-${kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    actor,
    at: Date.now(),
    event: kind,
    detail: payload,
  };
  const target = resolveLogPath(logPath);
  try {
    mkdirSync(path.dirname(target), { recursive: true });
    appendFileSync(target, JSON.stringify(record) + '\n', 'utf8');
    return true;
  } catch (e) {
    failureCount += 1;
    const message = e instanceof Error ? e.message : String(e);
    lastError = message;
    console.warn('[service-audit] 审计日志写入失败:', message);
    try {
      process.stderr.write(
        `[service-audit][FAILED] kind=${kind} actor=${actor} path=${target} err=${message}\n`,
      );
    } catch {
      // stderr 本身不可写时不再二次抛错，避免审计失败反噬业务
    }
    return false;
  }
}
