import { appendFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER = fileURLToPath(new URL('../../..', import.meta.url));
const SERVICE_AUDIT_LOG_PATH = path.resolve(SERVER, '..', '.self-upgrade', 'service-audit.jsonl');

/** 内容哈希前 8 位（审计行记变更摘要用）。 */
export function sha8(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 8);
}

/**
 * 服务层内部写点追加式审计（R12-4 · G1/G2/G3/G6/G7 收口）。
 *
 * 追加模式沿用 `rsi/baseline-audit.ts:118 writeAuditLog`：单行 JSONL、追加写、
 * 失败不阻断（catch 住 warn）。与重锚审计分流——本模块只记服务层内部写点事件，
 * 不写 `.self-upgrade/baseline-audit.jsonl`（那条按 ReanchorAudit 解析，混入会被解析崩）。
 *
 * @param kind    事件类别（与登记表 symbol/audit_at 对应）：
 *                lesson-deposit / propose-stage / mcp-config-save /
 *                rsi-domain-restore / rsi-bridge-evidence
 * @param payload 写点摘要（条目数 / 提案 id / 前后名单与数量 / rel 路径 / 哈希前 8 位等）
 * @param actor   写点触发方（session id / internal / producer 等）
 */
export function appendServiceAudit(
  kind: string,
  payload: Record<string, unknown>,
  actor: string,
): void {
  const record = {
    auditId: `svc-${kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    actor,
    at: Date.now(),
    event: kind,
    detail: payload,
  };
  try {
    mkdirSync(path.dirname(SERVICE_AUDIT_LOG_PATH), { recursive: true });
    appendFileSync(SERVICE_AUDIT_LOG_PATH, JSON.stringify(record) + '\n', 'utf8');
  } catch (e) {
    console.warn('[service-audit] 审计日志写入失败:', e instanceof Error ? e.message : e);
  }
}
