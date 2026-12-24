/**
 * 权限契约权威服务 —— 装配层门面（A-14 落地）。
 *
 * 职责：集中持有服务端签名器、哈希器、撤销登记簿、以及「会话 → 活跃契约」映射，
 * 向 gateway 调用点提供可选的 ContractGateContext。
 *
 * 启用语义（数据驱动，向后兼容）：
 *  - 只有显式为某会话签发契约（issueRoot）后，该会话的工具调用才走契约叠加校验；
 *  - 未签契约的会话 gateFor() 返回 undefined → runGateway 原样放行，现有行为不变。
 *  这样落地「能力可用」但不擅自改变默认执行语义（红线：保护现有 2424 测试）。
 *
 * 纯内存：不碰 DB/网络/文件。服务端签名密钥由装配层注入（应来自受保护环境，非 Agent 可写根）。
 */
import { randomBytes } from 'node:crypto';
import {
  canonicalPayload, delegate, demoSignPort, isActive,
  KNOWN_CAPABILITIES, type Capability, type PermissionContract, type SignPort, type HashPort,
  type DelegateSpec,
} from './permission-contract.js';
import { RevocationRegistry } from './revocation-registry.js';
import { hmacSignPort, sha256Like, type AccessRequest } from './decision-audit.js';
import type { ContractGateContext } from './contract-gate.js';

interface ActiveContract {
  contract: PermissionContract;
  signature: string;
}

/** 内置工具的精确能力映射（不靠 includes('.')——内置工具名如 calc.evaluate 也带点，不能误判为 mcp）。 */
const BUILTIN_CAPABILITY: Record<string, Capability> = {
  'fs.read': 'fs.read', 'fs.list': 'fs.read', 'fs.glob': 'fs.read', 'code.search': 'fs.read',
  'fs.write': 'fs.write',
  'sys.exec': 'shell.exec', 'rsi.exec': 'shell.exec', 'eval.run': 'shell.exec',
  'test.run': 'shell.exec', 'type.check': 'shell.exec', 'code.check': 'shell.exec',
  'http.request': 'net.fetch', 'web.search': 'net.fetch',
  'agent.verify': 'agent.spawn',
  // R32-C1：补全 30 个内置工具的能力分类（此前 16/30 落 'other' → 一旦签发契约即 UNKNOWN_CAPABILITY 全拒）。
  // 只读分析类 → fs.read；落盘类 → fs.write；无外部副作用的纯计算 → compute。
  'baseline.drift_check': 'fs.read', 'baseline.audit_log': 'fs.read', 'code.annotate': 'fs.read',
  'code.review': 'fs.read', 'fullstack.adapt': 'fs.read', 'page.design': 'fs.read',
  'post.sync.verify': 'fs.read',
  'code.merge': 'fs.write', 'merge.adapt': 'fs.write', 'tool.forge': 'fs.write', 'eval.propose': 'fs.write',
  'calc.evaluate': 'compute', 'json.format': 'compute', 'text.diff': 'compute',
  'time.now': 'compute', 'uuid.generate': 'compute',
};
/** 工具名 → 能力动词（未知工具归 other；other 不在白名单，需显式授权才放行）。 */
export function toolToCapability(toolName: string): Capability {
  const n = String(toolName || '');
  if (BUILTIN_CAPABILITY[n]) return BUILTIN_CAPABILITY[n];
  // MCP 工具用 mcp__ 前缀标识（CodeLens 约定）；不用 includes('.')，避免误伤内置带点工具名。
  if (n.startsWith('mcp__')) return 'mcp.call';
  return 'other';
}

/**
 * 从工具参数提取资源标识（点分格式，与契约 ResourceConstraint 的段级匹配对齐）。
 * A-5 修复：资源即路径本身，**不加 cap 前缀**——契约 allowPaths 是资源路径 glob（如 'repo.**'），
 * 加 'cap.' 前缀会让任何自定义路径约束永远不匹配（默认 ['**'] 掩盖了它）。
 */
export function toolToResource(toolName: string, args: Record<string, unknown>): string {
  const raw = typeof args.path === 'string' ? args.path
    : typeof args.newPath === 'string' ? args.newPath
    : typeof args.url === 'string' ? args.url
    : typeof args.command === 'string' ? args.command
    : typeof args.pattern === 'string' ? args.pattern
    : '';
  // 归一化：去协议/前导尾斜杠，按 / . \ 分段，保留路径语义；空资源退化为工具名分段。
  const cleaned = raw.replace(/^https?:\/\//, '').replace(/^\/+|\/+$/g, '').split(/[/.\\]/).filter(Boolean).join('.');
  return cleaned || String(toolName || 'unknown').replace(/[^a-zA-Z0-9]/g, '.');
}

export class ContractAuthority {
  readonly signer: SignPort;
  readonly hasher: HashPort;
  readonly revocations: RevocationRegistry;
  private readonly active = new Map<string, ActiveContract>();

  constructor(opts?: {
    /** 服务端签名密钥（受保护环境注入）；缺省用内置默认（仅开发/测试）。 */
    signingKey?: string;
    signer?: SignPort;
    hasher?: HashPort;
  }) {
    this.hasher = opts?.hasher ?? sha256Like();
    // A-1/B 对抗真问题：未配 signingKey 时用硬编码兜底 → 攻击者可预测签名伪造契约。
    // 改为启动时随机密钥（不可预测；契约表本就内存态、重启即失效，语义一致）。
    const providedKey = typeof opts?.signingKey === 'string' && opts.signingKey.length > 0;
    const signingKey = opts?.signingKey || randomBytes(32).toString('hex');
    if (!opts?.signer) {
      // FIX(弱签名)：默认不再走 demoSignPort(弱哈希)，而是 HMAC-SHA256。
      // 仅当注入了自定义 hasher 时保留 demoSignPort 以兼容既有「注入哈希」的探针/测试；
      // 任何 demo/临时密钥路径都明确警告，生产应注入受保护的持久化密钥或真 signer。
      if (!providedKey) {
        console.warn('[contract-authority] 未注入 signingKey/signer：使用进程内随机密钥 + HMAC-SHA256；契约仅内存态、重启即失效，生产环境应注入受保护且持久化的 signingKey 或真 signer。');
      } else if (opts?.hasher) {
        console.warn('[contract-authority] 注入了自定义 hasher：签名回落到 demoSignPort(hash+key)，请确认该 hasher 抗碰撞（推荐 SHA-256 及以上）。');
      }
    }
    this.signer = opts?.signer ?? (opts?.hasher
      ? demoSignPort(this.hasher, signingKey)
      : hmacSignPort(signingKey));
    this.revocations = new RevocationRegistry(this.signer);
  }

  /** 为会话签发根契约（初始授予全部已知能力 + 默认约束）。返回签名后的契约。 */
  issueRoot(sessionId: string, opts?: {
    capabilities?: Capability[];
    audience?: string;
    expiresAt?: number;
    onBehalfOf?: string;
    constraints?: PermissionContract['constraints'];
  }): { contract: PermissionContract; signature: string } {
    const now = Date.now();
    const contract: PermissionContract = {
      id: `root:${sessionId}`,
      capabilities: [...(opts?.capabilities ?? KNOWN_CAPABILITIES)],
      constraints: opts?.constraints ?? {
        allowPaths: ['**'], denyPaths: [], allowHosts: ['**'], denyHosts: [],
        allowCmds: ['**'], denyCmds: [],
      },
      audience: opts?.audience ?? `session:${sessionId}`,
      issuedAt: now - 1,
      expiresAt: opts?.expiresAt ?? now + 24 * 3600 * 1000,
      onBehalfOf: opts?.onBehalfOf ?? `session:${sessionId}`,
      depth: 0,
      revokeVersion: 0,
    };
    const signature = this.signer.sign(canonicalPayload(contract))!;
    this.active.set(sessionId, { contract, signature });
    this.revocations.register(contract.id, contract.onBehalfOf, null);
    return { contract, signature };
  }

  /**
   * 取或签发该会话的根契约（R32-C1 · D-02 启用后的唯一签发入口）：
   *  - 无契约 → 签发根契约（renewed=false）；
   *  - 已签发且仍有效（未过期、未撤销）→ 复用同一份（renewed=false）；
   *  - 已过期 → 重签一份（renewed=true）——否则 24h 后 gateFor 仍产出 ctx，整会话被 deny('inactive')；
   *  - 已撤销 → 返回 null（不得静默复活被撤销的会话）。
   */
  ensureRoot(sessionId: string, opts?: {
    capabilities?: Capability[];
    audience?: string;
    expiresAt?: number;
    onBehalfOf?: string;
    constraints?: PermissionContract['constraints'];
  }): { contract: PermissionContract; signature: string; renewed: boolean } | null {
    const active = this.active.get(sessionId);
    if (active) {
      if (this.revocations.isRevoked(active.contract.id, active.contract.revokeVersion)) return null;
      if (isActive(active.contract, Date.now())) {
        return { contract: active.contract, signature: active.signature, renewed: false };
      }
    }
    const issued = this.issueRoot(sessionId, opts);
    return { ...issued, renewed: active != null };
  }

  /** 为会话派生子契约（委托链：能力只减不增、deny 只增不减）。 */
  delegateFor(sessionId: string, spec: DelegateSpec): { contract: PermissionContract; signature: string } | null {
    const active = this.active.get(sessionId);
    if (!active) return null;
    // R12-C3：撤销只记在登记簿（契约对象 revokeVersion 仍 0），不查登记簿会从已撤销的根
    // 继续签出「验签通过、isRevoked=false」的新子契约 —— 撤销等于被绕开。
    if (this.revocations.isRevoked(active.contract.id, active.contract.revokeVersion)) return null;
    const derived = delegate(active.contract, spec, this.signer, Date.now());
    if (!derived) return null;
    this.revocations.register(derived.contract.id, derived.contract.onBehalfOf, active.contract.id);
    return derived;
  }

  /** 撤销会话根契约（级联全部子契约）。 */
  revokeSession(sessionId: string): boolean {
    const active = this.active.get(sessionId);
    if (!active) return false;
    return this.revocations.revoke(active.contract.id, active.contract.revokeVersion + 1, this.signer);
  }

  /** 会话是否已签发契约（未签发 = 不启用契约校验）。 */
  hasContract(sessionId: string): boolean { return this.active.has(sessionId); }

  /**
   * 产出某次工具调用的契约上下文。未签契约的会话返回 undefined（→ gateway 原样放行）。
   */
  gateFor(sessionId: string, toolName: string, args: Record<string, unknown>, now = Date.now()): ContractGateContext | undefined {
    const active = this.active.get(sessionId);
    if (!active) return undefined;
    const request: AccessRequest = {
      capability: toolToCapability(toolName),
      resource: toolToResource(toolName, args),
      window: { now },
    };
    return {
      contract: active.contract,
      signature: active.signature,
      sign: this.signer,
      hash: this.hasher,
      audience: active.contract.audience,
      now,
      request,
      contractDigest: this.hasher.hash(canonicalPayload(active.contract)),
      registry: this.revocations,
    };
  }
}
