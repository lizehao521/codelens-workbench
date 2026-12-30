/**
 * 会话业务编排（F-17 / §5 批次 3.2）：纯函数，不依赖 Express 请求/响应。
 * 从 controllers/sessions.controller.ts 下沉设备令牌签发与 session 详情组装；
 * 异常类型、错误码与响应字段集合全部由 HTTP 适配层沿原样保持。
 */

import { randomBytes } from 'node:crypto';
import type { SessionRepository, SessionRow } from '../../repositories/session.repository.js';
import type { MessageRepository } from '../../repositories/message.repository.js';
import type { ToolCallRepository } from '../../repositories/tool-call.repository.js';
import type { ApprovalRepository } from '../../repositories/approval.repository.js';
import { DEVICE_TOKEN_RE } from '../memory/session-access.js';
import { generateRecoveryCode, recoveryCodeHash } from '../recovery.service.js';
import { sha256Hex } from '../../utils/hash.js';
import {
  publicSession,
  toApprovalView,
  toMessageView,
  toToolCallView,
} from './session.mapper.js';

interface CreateSessionFields {
  provider: string;
  model: string;
  title?: string;
}

/**
 * BUG-8（Round 4 回归，方案 B）：请求头携带有效旧设备令牌时复用而非新签发。
 * 一台设备（同浏览器）多会话共享同一令牌——GET /sessions 按令牌哈希聚合，
 * 若每次 create() 都轮换令牌，列表只剩「当前令牌归属」的会话（方案 A 时期实测只剩 1 个）。
 * 无令牌 / 格式非法 = 新设备首次创建，仍走新签发；复用不引入越权。
 * NEW15 P-11：设备令牌是**可转让凭证**（按哈希过滤/鉴权会话），必须来自 CSPRNG。
 * Math.random 是 PRNG（内部状态可由少量输出反推），且仓库其它 ID 一律 randomUUID——
 * 这里曾是唯一的例外。12 字节 = 24 hex，长度与旧格式完全一致（dt_ + 24 hex）。
 */
export function createSessionForDevice(
  sessions: SessionRepository,
  input: CreateSessionFields,
  presentedToken: string | undefined,
): { session: SessionRow; recoveryCode: string; deviceToken: string } {
  const presented = (presentedToken ?? '').trim();
  const deviceToken = DEVICE_TOKEN_RE.test(presented)
    ? presented
    : `dt_${randomBytes(12).toString('hex')}`;
  const recoveryCode = generateRecoveryCode();
  // 单条 INSERT 原子写入：恢复码哈希由回调按真实 session id 加盐计算（无占位哈希/二次 UPDATE）。
  const session = sessions.createWithRecoveryCode(
    {
      provider: input.provider,
      model: input.model,
      title: input.title,
      deviceTokenHash: sha256Hex(deviceToken),
    },
    (id) => recoveryCodeHash(recoveryCode, id),
  );
  return { session, recoveryCode, deviceToken };
}

/** 组装 GET /sessions/:id 的完整详情对象；归属校验仍在 controller。 */
export function buildSessionDetail(
  messages: MessageRepository,
  toolCalls: ToolCallRepository,
  approvals: ApprovalRepository,
  session: SessionRow,
) {
  const messageRows = messages.listBySession(session.id);
  const toolCallRows = toolCalls.listBySession(session.id);
  const approvalRows = approvals.listBySession(session.id);
  // AUDIT-028 投影：精确 token 用量（messages.usage_json 聚合），与 total_tokens 估值并存。
  const usage = messages.usageBySession(session.id);
  return {
    session: publicSession(session),
    messages: messageRows.map(toMessageView),
    toolCalls: toolCallRows.map(toToolCallView),
    approvals: approvalRows.map(toApprovalView),
    usage: {
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      totalTokens: usage.promptTokens + usage.completionTokens,
    },
  };
}
