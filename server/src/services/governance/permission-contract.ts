// A-14 candidate — 统一权限契约治理层：契约内核 + 委托链（督导综合 A/B 双开设计 + 对抗自评弱点）
// 红线：纯新增模块，不改 src/、不改 tests/、不 promote 到 CI。
// 架构分层（用户强调）：类型层 → 端口层(SignPort/HashPort 可注入) → 契约内核层 → 委托治理层，单向依赖、端口可替换。
//
// 设计来源（双开）：A 侧「契约内核+委托链」设计 + 自评弱点；B 侧「决策点+审计链」对委托的攻击面。
// 督导加固：①规范化载荷序列化(字段顺序固定)防验签绕过；②deny 集合并集去重(顺序无关)防构造绕过；
//   ③撤销用签名覆盖+版本号(非布尔位)防浅拷贝不同步；④audience 分段匹配(非裸前缀)防回溯链断裂；
//   ⑤能力动词白名单 fail-closed；⑥跳数上限；⑦deny 只增不减、能力只减不增、audience 只收不放。

/* ==================== 类型层 ==================== */
export type Capability =
  | 'fs.read' | 'fs.write' | 'shell.exec' | 'net.fetch'
  | 'agent.spawn' | 'mcp.call' | 'compute' | 'other';

/** 已知能力动词白名单（未知一律 fail-closed，不 String() 强转）。 */
export const KNOWN_CAPABILITIES: readonly Capability[] = [
  'fs.read', 'fs.write', 'shell.exec', 'net.fetch', 'agent.spawn', 'mcp.call', 'compute',
];
/** 委托跳数上限（AWS 2026 三层策略：≤5 跳）。 */
export const MAX_DELEGATION_DEPTH = 5;

export interface ResourceConstraint {
  allowPaths: string[];
  denyPaths: string[];
  allowHosts: string[];
  denyHosts: string[];
  allowCmds: string[];
  denyCmds: string[];
}
export interface PermissionContract {
  id: string;
  capabilities: Capability[];
  constraints: ResourceConstraint;
  /** 受众绑定：契约只对完全相等或分段子域的调用方生效。 */
  audience: string;
  issuedAt: number;
  expiresAt: number;
  /** 原始用户（on-behalf-of 根），委托链全程不变。 */
  onBehalfOf: string;
  /** 委托深度：根契约=0，每 delegate 一次 +1，> MAX_DELEGATION_DEPTH 拒绝。 */
  depth: number;
  /** 撤销版本号：0=未撤销，递增；撤销签名覆盖，浅拷贝无法回滚。 */
  revokeVersion: number;
}
export interface DelegateSpec {
  childId: string;
  capabilities: Capability[];
  constraints: Partial<ResourceConstraint>;
  audience: string;
  expiresAt?: number;
}

/* ==================== 端口层（可注入替换） ==================== */
export interface SignPort {
  /** 对规范化载荷签名；返回 null 表示签名失败（fail-closed）。 */
  sign(canonicalPayload: string): string | null;
  /** 验签；任何异常Must返回 false。 */
  verify(canonicalPayload: string, signature: string): boolean;
}
export interface HashPort { hash(input: string): string; }

/** 演示用确定性签名端口（仅写真探针用，非生产）：key 决定 HMAC 风格摘要。 */
export function demoSignPort(hash: HashPort, key: string): SignPort {
  return {
    sign(payload) { return hash.hash(`${key}|${payload}`); },
    verify(payload, sig) {
      try { return hash.hash(`${key}|${payload}`) === sig; } catch { return false; }
    },
  };
}

/* ==================== 契约内核层 ==================== */
/**
 * 规范化载荷：字段顺序固定 + 数组排序，杜绝「字段顺序不稳导致验签绕过」（A 自评弱点1）。
 * 用定长分隔，避免拼接歧义（audience/onBehalfOf 含分隔符时也不混淆）。
 */
export function canonicalPayload(c: PermissionContract): string {
  const arr = (v: readonly string[]) => [...v].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).map(s => encodeURIComponent(s)).join(',');
  const rc = c.constraints;
  return [
    c.id, arr(c.capabilities),
    arr(rc.allowPaths), arr(rc.denyPaths),
    arr(rc.allowHosts), arr(rc.denyHosts),
    arr(rc.allowCmds), arr(rc.denyCmds),
    c.audience, String(c.issuedAt), String(c.expiresAt),
    c.onBehalfOf, String(c.depth), String(c.revokeVersion),
  ].map(s => String(s).length + ':' + s).join('|');
}

/** 能力动词校验：非白名单字符串一律 fail-closed。 */
function isKnownCapability(v: unknown): v is Capability {
  return typeof v === 'string' && (KNOWN_CAPABILITIES as readonly string[]).includes(v);
}

/** 受众分段匹配：完全相等 或 child 是 parent 的分段子域（如 app.tool ⊂ app），拒绝裸前缀绕过。 */
export function audienceWithin(child: string, parent: string): boolean {
  if (typeof child !== 'string' || typeof parent !== 'string' || !child || !parent) return false;
  if (child === parent) return true;
  return child.startsWith(parent + '.');
}

/** 契约是否在有效期内（temporal + 撤销 + 字段健全）。 */
export function isActive(c: PermissionContract, now: number): boolean {
  if (!c || c.revokeVersion !== 0) return false;
  if (typeof now !== 'number' || !Number.isFinite(now)) return false;
  if (typeof c.issuedAt !== 'number' || !Number.isFinite(c.issuedAt)) return false;
  if (typeof c.expiresAt !== 'number' || !Number.isFinite(c.expiresAt)) return false;
  if (now < c.issuedAt || now >= c.expiresAt) return false;
  if (!Array.isArray(c.capabilities) || c.capabilities.every(v => !isKnownCapability(v))) return false;
  // F5 加固（B 对抗真 bug）：depth 必须是非负整数，异常值（-1/NaN/小数）一律 fail-closed。
  if (!Number.isInteger(c.depth) || c.depth < 0 || c.depth > MAX_DELEGATION_DEPTH) return false;
  if (!Number.isInteger(c.revokeVersion) || c.revokeVersion < 0) return false;
  return true;
}

/** 验签：载荷规范化 + 端口验签，异常吞掉返回 false（fail-closed）。 */
export function verify(c: PermissionContract, signature: string, sign: SignPort): boolean {
  if (!c || typeof signature !== 'string' || !signature) return false;
  try { return sign.verify(canonicalPayload(c), signature); } catch { return false; }
}

/* ==================== 段级模式包含（R15-C3 / P-05） ==================== */
/**
 * 路径/资源模式包含（child ⊆ parent），与 decision-audit.segmentMatch 同口径：
 *  - '*' 匹配单个段；末尾 '**' 吸收 ≥1 个剩余段；中间 '**' 按字面量（不可能匹配）。
 *  - 父 '**' 是全匹配：任何非空模式都是它的收窄。
 *  - 仅当 child 匹配的每个资源都被 parent 匹配时才返回 true（反向/异域一律 false）。
 */
export function pathPatternSubset(child: string, parent: string): boolean {
  if (typeof child !== 'string' || typeof parent !== 'string' || !child || !parent) return false;
  if (child === parent) return true;
  if (parent === '**') return true; // 父全匹配 → 任何非空模式都是收窄
  const c = child.split('.');
  const p = parent.split('.');
  const cWild = c[c.length - 1] === '**';
  const pWild = p[p.length - 1] === '**';
  const cCore = cWild ? c.slice(0, -1) : c;
  const pCore = pWild ? p.slice(0, -1) : p;
  if (cCore.length === 0) return false; // child '**' 只能被 '**' 父覆盖（上面已处理）
  if (!pWild) {
    if (cWild) return false; // 子匹配任意长，父只匹配定长 → 非子集
    if (cCore.length !== pCore.length) return false;
  } else if (cWild) {
    if (cCore.length < pCore.length) return false; // 子比父的前缀还短 → 放出父不覆盖的资源
  } else if (cCore.length <= pCore.length) {
    return false; // 定长子必须比父前缀至少多 1 段（父 '**' 至少吸收 1 段）
  }
  for (let i = 0; i < pCore.length; i++) {
    if (pCore[i] === '*') continue; // 父通配任意单段
    if (cCore[i] !== pCore[i]) return false; // 子 '*' / 不同字面量都收窄不到父字面量
  }
  return true;
}

/** 主机模式包含，与 decision-audit.hostMatch 同口径：模式是资源的前导段（可短于资源），'**' 全匹配。 */
export function hostPatternSubset(child: string, parent: string): boolean {
  if (typeof child !== 'string' || typeof parent !== 'string' || !child || !parent) return false;
  if (child === parent) return true;
  if (parent === '**') return true;
  if (child === '**') return false;
  const c = child.split('.');
  const p = parent.split('.');
  if (c.length < p.length) return false; // 子比父的约束段还短 → 命中父不覆盖的资源
  for (let i = 0; i < p.length; i++) {
    if (p[i] === '*') continue;
    if (c[i] !== p[i]) return false;
  }
  return true;
}

/** 命令模式包含，与 decision-audit.cmdMatch 同口径：空白归一后的词前缀（'git' 覆盖 'git status'）。 */
export function cmdPatternSubset(child: string, parent: string): boolean {
  if (typeof child !== 'string' || typeof parent !== 'string') return false;
  const norm = (s: string): string => s.trim().replace(/\s+/g, ' ');
  const c = norm(child);
  const p = norm(parent);
  if (!c || !p) return false;
  if (p === '**') return true;
  if (c === '**') return false;
  return c === p || c.startsWith(p + ' ');
}

/* ==================== 委托治理层 ==================== */
/** deny 只增不减、allow 只减不增；deny 集合取并集（顺序无关，A 自评弱点2 加固）。 */
function mergeConstraints(
  parent: ResourceConstraint,
  requested: Partial<ResourceConstraint>,
): ResourceConstraint | null {
  if (!parent || !requested || typeof requested !== 'object') return null;
  const union = (a: readonly string[], b: readonly string[] | undefined): string[] => {
    const set = new Set(Array.isArray(a) ? a : []);
    if (Array.isArray(b)) for (const x of b) if (typeof x === 'string') set.add(x);
    return [...set].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  };
  // R15-C3（P-05）：allow 收窄从「精确串」升级为「段级包含」（与 decision-audit 的
  // segmentMatch / hostMatch / cmdMatch 同口径）——父 ['**'] 可收窄为 ['src.**']；
  // 放大（父 ['src.**'] 请求 ['**'] / ['docs.**']）仍 fail-closed 拒绝。
  const subset = (
    child: readonly string[] | undefined,
    p: readonly string[],
    within: (c: string, par: string) => boolean,
  ): string[] => {
    const c = Array.isArray(child) ? child : p;
    return c.every((x) => typeof x === 'string' && p.some((pp) => within(x, pp)))
      ? [...new Set(c)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)) : [];
  };
  const allowPaths = subset(requested.allowPaths, parent.allowPaths, pathPatternSubset);
  const allowHosts = subset(requested.allowHosts, parent.allowHosts, hostPatternSubset);
  const allowCmds = subset(requested.allowCmds, parent.allowCmds, cmdPatternSubset);
  // allow 子集校验失败（返回空但父非空）→ 视为越权，fail-closed
  if (parent.allowPaths.length && !allowPaths.length) return null;
  if (parent.allowHosts.length && !allowHosts.length) return null;
  if (parent.allowCmds.length && !allowCmds.length) return null;
  return {
    allowPaths, allowHosts, allowCmds,
    denyPaths: union(parent.denyPaths, requested.denyPaths),
    denyHosts: union(parent.denyHosts, requested.denyHosts),
    denyCmds: union(parent.denyCmds, requested.denyCmds),
  };
}

/**
 * 委托：子契约能力 ⊆ 父、deny ⊇ 父、audience 收窄、深度+1≤上限、expiresAt 不晚于父。
 * 任何不满足 fail-closed 返回 null。返回 {contract, signature}，签名覆盖载荷防篡改。
 */
export function delegate(
  parent: PermissionContract,
  spec: DelegateSpec,
  sign: SignPort,
  now: number,
): { contract: PermissionContract; signature: string } | null {
  if (!parent || !spec || !sign) return null;
  if (!isActive(parent, now)) return null;
  if (typeof spec.childId !== 'string' || !spec.childId) return null;
  if (!Array.isArray(spec.capabilities) || spec.capabilities.some(v => !isKnownCapability(v))) return null;
  const parentCaps = new Set(parent.capabilities);
  if (spec.capabilities.some(c => !parentCaps.has(c))) return null; // 能力只减不增
  if (!audienceWithin(spec.audience, parent.audience)) return null; // audience 只收不放
  const depth = parent.depth + 1;
  if (!Number.isInteger(depth) || depth > MAX_DELEGATION_DEPTH) return null; // 跳数上限
  const constraints = mergeConstraints(parent.constraints, spec.constraints);
  if (!constraints) return null;
  const expiresAt = typeof spec.expiresAt === 'number' && Number.isFinite(spec.expiresAt)
    ? Math.min(spec.expiresAt, parent.expiresAt) : parent.expiresAt;
  if (expiresAt <= now) return null;
  const child: PermissionContract = {
    id: spec.childId,
    capabilities: [...new Set(spec.capabilities)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)) as Capability[],
    constraints,
    audience: spec.audience,
    issuedAt: now,
    expiresAt,
    onBehalfOf: parent.onBehalfOf, // 原始用户全程不变（B 自评弱点2：防中间人伪造委托深度/身份）
    depth,
    revokeVersion: 0,
  };
  const signature = sign.sign(canonicalPayload(child));
  return signature ? { contract: child, signature } : null;
}

/**
 * 撤销：用递增版本号 + 服务端签名覆盖，杜绝「revoke 仅布尔位、浅拷贝不同步」（A 自评弱点3）。
 * 撤销后 canonicalPayload 改变，旧签名不再匹配；任何持有旧副本者验签失败即 fail-closed。
 *
 * ⚠ 架构边界（B 对抗 F1/F3 写真确认，非本纯函数层可自洽解决）：
 *  本层无共享状态，revoke 返回的是**新对象**，旧的 {contract,signature} 副本仍可验签通过；
 *  已签发的子契约（onBehalfOf 相同但独立载荷）也不会随根撤销自动失效。
 *  真正的"全链撤销"必须由**装配层**承担：维护一份 revokeVersion 登记簿（按 contract.id → 最高版本），
 *  verify/isActive 前先查登记簿，版本落后即拒；子契约登记时关联 rootId，根撤销级联标记。
 *  可与 A-13 ThreadManager 的 running 表 / 撤销事件同层装配。本候选只提供版本号与签名原语，
 *  不越界实现共享状态（红线：不碰 DB / 不改 src）。
 */
export function revoke(
  contract: PermissionContract,
  sign: SignPort,
): { contract: PermissionContract; signature: string } | null {
  if (!contract || !sign) return null;
  const revoked: PermissionContract = { ...contract, revokeVersion: contract.revokeVersion + 1 };
  const signature = sign.sign(canonicalPayload(revoked));
  return signature ? { contract: revoked, signature } : null;
}

/** 原始用户回溯：返回 on-behalf-of 根，委托链全程不变。 */
export function onBehalfOf(c: PermissionContract): string {
  return c && typeof c.onBehalfOf === 'string' ? c.onBehalfOf : '';
}
