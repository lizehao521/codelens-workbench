// A-14 candidate — 统一权限契约治理层：统一决策点 + 审计证据链（督导综合 A/B 双开设计 + 对抗自评弱点）
// 红线：纯新增模块，不改 src/、不改 tests/、不 promote 到 CI。
// 架构分层：类型层 → 端口层(HashPort 可注入) → 决策层 → 审计层，单向依赖、端口可替换。
//
// 设计来源（双开）：B 侧「决策点+审计链」设计 + 自评弱点；A 侧「契约内核」对决策的攻击面。
// 督导加固：①资源匹配用段级通配(非裸前缀)且 deny 覆盖 allow（B 自评弱点1）；
//   ②决策直接消费已签名的委托深度/原始用户(由 A 侧契约提供)，不再自记裸 justification（B 自评弱点2）；
//   ③verifyChain 同时验 contractDigest 与当前生效契约一致（B 自评弱点3）；
//   ④未知能力 fail-closed；⑤过期拒绝；⑥拒绝返回结构化 DecisionError，不静默重试。
//   ⑦（轮 12 / R12-C1/C2）按能力分派三张约束表（net.fetch→hosts、shell.exec→cmds、其余→paths），
//     契约形状不合（capabilities/约束表非数组）→ INVALID_REQUEST（此前 TypeError 直抛）。

import { createHmac } from 'node:crypto';
import { safeEqualHex, sha256Hex } from '../../utils/hash.js';
import { KNOWN_CAPABILITIES, type Capability, type PermissionContract, type SignPort } from './permission-contract.js';

/* ==================== 类型层 ==================== */
export interface TimeWindow { now: number; }
export interface Justification {
  approval?: string;
  slaBreach?: boolean;
  deploymentWindow?: string;
}
export interface AccessRequest {
  capability: Capability;
  resource: string;
  window: TimeWindow;
  justification?: Justification;
}
export type DecisionKind = 'allow' | 'deny' | 'ask';
export type DecisionCode =
  | 'OK' | 'DENIED_BY_RULE' | 'UNKNOWN_CAPABILITY'
  | 'EXPIRED' | 'AUDIENCE_MISMATCH' | 'INVALID_REQUEST' | 'ASK_REQUIRED';
export interface Decision {
  kind: DecisionKind;
  code: DecisionCode;
  message: string;
  reason: string;
  matchedRules: string[];
  /** 审计所需：委托深度 + 原始用户（来自已签名契约，非请求自带）。 */
  depth: number;
  onBehalfOf: string;
  contractDigest: string;
}
/** 结构化拒绝：调用方据此向用户报告，禁止静默重试循环。 */
export interface DecisionError {
  code: DecisionCode;
  message: string;
  retryable: false;
}
export interface EvidenceRecord {
  seq: number;
  prevHash: string;
  hash: string;
  decision: Decision;
  timestamp: number;
}
export interface HashPort { hash(input: string): string; }

/* ==================== 端口层 ==================== */
/**
 * 历史导出名，实现已升级为真实 SHA-256（FIX-弱签名）。
 *
 * 为什么：旧实现是 32-bit FNV-1a，输出空间仅 2^32——契约签名与审计链 verifyChain
 * 都走它，可构造碰撞绕过验签（生日攻击约 2^16 次）。改用 utils/hash 的 sha256Hex，
 * 256-bit 输出且抗碰撞。名称保留以免破坏既有 import；审计链与契约签名统一到 SHA-256 口径。
 */
export function sha256Like(): HashPort {
  return { hash: (input: string) => sha256Hex(input) };
}

/**
 * HMAC-SHA256 签名端口：默认 signer，密钥不进载荷，抗碰撞且抗长度扩展。
 * 验签复用 safeEqualHex 的常量时间比较，避免按字节提前退出泄露签名前缀。
 * 生产可替换为 KMS 签名端口；写真探针仍可注入自定义 HashPort/SignPort。
 */
export function hmacSignPort(key: string): SignPort {
  const mac = (payload: string): string => createHmac('sha256', key).update(payload).digest('hex');
  return {
    sign(payload) {
      try { return mac(payload); } catch { return null; }
    },
    verify(payload, sig) {
      try { return safeEqualHex(mac(payload), sig); } catch { return false; }
    },
  };
}

/* ==================== 决策层 ==================== */
/**
 * 段级资源匹配：按 '.' 分段比较。
 *  - '*' 精确匹配单个段；
 *  - '**' **仅允许出现在末段**，匹配该位置起的任意剩余段（含 1 段以上）；
 *    出现在中间或首段的 '**' 按字面量处理（几乎不可能匹配 → 保守拒绝），
 *    杜绝 A 对抗发现的 `a.**.b` 误放行（中间 ** 吞掉后续 .b 约束）。
 *  - 裸前缀不绕过（B 自评弱点1）：'read' 不会命中 'read.secret'（段数不同）。
 */
export function segmentMatch(pattern: string, resource: string): boolean {
  if (typeof pattern !== 'string' || typeof resource !== 'string') return false;
  if (pattern === '' || resource === '') return false; // 空模式/空资源一律拒绝（边界加固）
  const p = pattern.split('.');
  const r = resource.split('.');
  for (let i = 0; i < p.length; i++) {
    const seg = p[i];
    if (seg === '**' && i === p.length - 1) {
      return r.length > i; // 末段 **：吸收至少 1 个剩余段
    }
    if (i >= r.length) return false; // 资源段数不足
    if (seg !== '*' && seg !== r[i]) return false; // 中间 ** 走字面量分支，不匹配真实段 → 拒绝
  }
  return p.length === r.length; // pattern 结束但资源还有多余段 → 不匹配
}

function anyMatch(patterns: readonly string[], resource: string): string | null {
  for (const p of patterns) if (segmentMatch(p, resource)) return p;
  return null;
}

/** 主机约束匹配（R12-C1）：资源是点分归一化串，主机是它的前导段。'*' 单段、'**' 全匹配。 */
function hostMatch(pattern: string, resource: string): boolean {
  if (pattern === '**') return true;
  const p = pattern.split('.');
  const r = resource.split('.');
  if (p.length > r.length) return false;
  for (let i = 0; i < p.length; i++) if (p[i] !== '*' && p[i] !== r[i]) return false;
  return true;
}

/** 命令约束匹配（R12-C1）：空白归一后的前缀匹配（'git' 命中 'git status'，'rm -rf' 命中 'rm -rf '）。 */
function cmdMatch(pattern: string, resource: string): boolean {
  const p = pattern.trim().replace(/\s+/g, ' ');
  if (!p) return false;
  if (p === '**') return true;
  const r = resource.trim().replace(/\s+/g, ' ');
  return r === p || r.startsWith(p + ' ');
}

/** 按能力分派约束表（R12-C1）：net.fetch → 主机表、shell.exec → 命令表、其余 → 路径表。 */
function pickConstraints(capability: Capability, rc: PermissionContract['constraints'], resource: string) {
  if (capability === 'net.fetch') {
    return { allow: rc.allowHosts.find((p) => hostMatch(p, resource)) ?? null,
      deny: rc.denyHosts.find((p) => hostMatch(p, resource)) ?? null };
  }
  if (capability === 'shell.exec') {
    return { allow: rc.allowCmds.find((p) => cmdMatch(p, resource)) ?? null,
      deny: rc.denyCmds.find((p) => cmdMatch(p, resource)) ?? null };
  }
  return { allow: anyMatch(rc.allowPaths, resource), deny: anyMatch(rc.denyPaths, resource) };
}

/** 段级 delete 语义（R15-C5 / P-07）：按 '.' 分段后存在完整 'delete' 段。
 *  此前用 resource.includes('delete') 子串启发式，'src.deleted' / 'notes.delete-me' 也被当删除进审批档。 */
function hasDeleteSegment(resource: string): boolean {
  return resource.split('.').some((seg) => seg === 'delete');
}

/** 契约形状校验（R12-C2，fail-closed）：capabilities 与六张约束表必须都是数组。 */
function shapeOk(c: PermissionContract, request: AccessRequest): boolean {
  const rc = c?.constraints;
  if (!c || !request || !request.window || typeof request.window.now !== 'number'
      || typeof request.resource !== 'string' || !Array.isArray(c.capabilities) || !rc) return false;
  return [rc.allowPaths, rc.denyPaths, rc.allowHosts, rc.denyHosts, rc.allowCmds, rc.denyCmds]
    .every((list) => Array.isArray(list));
}

/**
 * 统一决策点：契约 × 请求 → allow/deny/ask + 结构化理由。
 * 规则优先级：INVALID_REQUEST > UNKNOWN_CAPABILITY > EXPIRED > AUDIENCE_MISMATCH > DENY(deny 覆盖 allow) > ASK > ALLOW。
 * deny 覆盖 allow：命中任一 deny 规则即 deny，即便同时命中 allow。
 */
export function decide(
  contract: PermissionContract,
  request: AccessRequest,
  contractDigest: string,
  audience: string,
): Decision | DecisionError {
  if (!shapeOk(contract, request)) {
    return { code: 'INVALID_REQUEST', message: '请求或契约字段不合法', retryable: false };
  }
  // R32-C1：白名单改引 KNOWN_CAPABILITIES（单一事实源；此前硬编码复制一份 → 加能力易漏）。
  if (typeof request.capability !== 'string'
      || !(KNOWN_CAPABILITIES as readonly string[]).includes(request.capability)) {
    return { code: 'UNKNOWN_CAPABILITY', message: `未知能力动词：${String(request.capability)}`, retryable: false };
  }
  const now = request.window.now;
  if (!Number.isFinite(now) || now < contract.issuedAt || now >= contract.expiresAt || contract.revokeVersion !== 0) {
    return { code: 'EXPIRED', message: '契约已过期或已撤销', retryable: false };
  }
  if (audience !== contract.audience && !audience.startsWith(contract.audience + '.')) {
    return { code: 'AUDIENCE_MISMATCH', message: '调用方受众与契约绑定不符', retryable: false };
  }
  if (!contract.capabilities.includes(request.capability)) {
    return { kind: 'deny', code: 'DENIED_BY_RULE', message: `契约未授予能力：${request.capability}`,
      reason: 'capability-not-granted', matchedRules: ['capabilities'], depth: contract.depth,
      onBehalfOf: contract.onBehalfOf, contractDigest };
  }
  // R32-C1：compute = 纯本地计算（无外部资源）→ 能力授予即允许，不查路径/主机/命令约束。
  if (request.capability === 'compute') {
    return { kind: 'allow', code: 'OK', message: '允许', reason: 'compute-no-resource',
      matchedRules: ['capability:compute'], depth: contract.depth,
      onBehalfOf: contract.onBehalfOf, contractDigest };
  }
  const { allow, deny } = pickConstraints(request.capability, contract.constraints, request.resource);
  if (deny) {
    return { kind: 'deny', code: 'DENIED_BY_RULE', message: `命中 deny 规则：${deny}`,
      reason: 'deny-overrides-allow', matchedRules: [`deny:${deny}`], depth: contract.depth,
      onBehalfOf: contract.onBehalfOf, contractDigest };
  }
  if (!allow) {
    return { kind: 'deny', code: 'DENIED_BY_RULE', message: '资源未命中任何 allow 规则（默认拒绝）',
      reason: 'deny-by-default', matchedRules: [], depth: contract.depth,
      onBehalfOf: contract.onBehalfOf, contractDigest };
  }
  // 高危能力（shell.exec / agent.spawn）或写操作 → ask（人工审批档）
  const needsAsk = request.capability === 'shell.exec' || request.capability === 'agent.spawn'
    || (request.capability === 'fs.write' && hasDeleteSegment(request.resource));
  if (needsAsk) {
    return { kind: 'ask', code: 'ASK_REQUIRED', message: '该操作需人工审批',
      reason: 'high-risk-requires-approval', matchedRules: [`allow:${allow}`, 'risk:high'],
      depth: contract.depth, onBehalfOf: contract.onBehalfOf, contractDigest };
  }
  return { kind: 'allow', code: 'OK', message: '允许', reason: 'matched-allow-rule',
    matchedRules: [`allow:${allow}`], depth: contract.depth,
    onBehalfOf: contract.onBehalfOf, contractDigest };
}

/** 判断是否为结构化错误（非 Decision）。 */
export function isDecisionError(v: Decision | DecisionError): v is DecisionError {
  return v != null && 'retryable' in v && (v as DecisionError).retryable === false;
}

/* ==================== 审计层 ==================== */
/** 证据载荷规范化（字段固定顺序），供哈希链使用。 */
function evidencePayload(e: Omit<EvidenceRecord, 'hash'>): string {
  const d = e.decision;
  // 纳入 reason / matchedRules / message：任何决策字段被篡改都必须破坏 hash（B15 真 bug 修复）。
  return [
    e.seq, e.prevHash, d.kind, d.code, d.reason, d.message,
    [...d.matchedRules].sort().join(','), d.contractDigest, d.depth, d.onBehalfOf, e.timestamp,
  ].map(s => String(s).length + ':' + String(s)).join('|');
}

/** 追加证据：prevHash 链接前一环，hash 覆盖本环全部字段，形成 tamper-evident 链。 */
export function appendEvidence(
  prev: EvidenceRecord | null,
  decision: Decision,
  timestamp: number,
  hash: HashPort,
): EvidenceRecord {
  const seq = prev ? prev.seq + 1 : 0;
  const prevHash = prev ? prev.hash : '0';
  const base = { seq, prevHash, decision, timestamp };
  return { ...base, hash: hash.hash(evidencePayload(base)) };
}

/**
 * 校验证据链：①每环 hash 自洽；②prevHash 衔接；③seq 连续；
 * ④每环 contractDigest 与当前生效契约摘要一致（B 自评弱点3：防历史契约被替换后链仍通过）。
 */
export function verifyChain(
  chain: readonly EvidenceRecord[],
  currentContractDigest: string,
  hash: HashPort,
): boolean {
  if (!Array.isArray(chain)) return false;
  let prevHash = '0';
  for (let i = 0; i < chain.length; i++) {
    const e = chain[i];
    if (!e || e.seq !== i || e.prevHash !== prevHash) return false;
    const { hash: stored, ...base } = e;
    if (hash.hash(evidencePayload(base)) !== stored) return false;
    if (e.decision.contractDigest !== currentContractDigest) return false;
    prevHash = e.hash;
  }
  return true;
}
