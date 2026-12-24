/**
 * 轮 12 · 治理层判据（契约内核 + 统一决策点 + Gateway 契约叠加闸）。
 *
 * 测试目的：把 A-14「能力型权限契约」的命门钉死 —— 规范化载荷、委托只减不增、
 * 段级资源匹配、deny 覆盖 allow、撤销验签、契约闸 fail-closed 顺序，
 * 以及决策点对 hosts/cmds 约束表的执行（R12-C1）与畸形契约 fail-closed（R12-C2）。
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/governance-contract.test.ts
 */
import { describe, expect, it } from 'vitest';
import {
  audienceWithin, canonicalPayload, cmdPatternSubset, delegate, hostPatternSubset, isActive,
  MAX_DELEGATION_DEPTH, pathPatternSubset, verify, revoke,
  type PermissionContract,
} from '../src/services/governance/permission-contract.js';
import {
  appendEvidence, decide, hmacSignPort, isDecisionError, segmentMatch, sha256Like, verifyChain,
  type Decision, type DecisionError,
} from '../src/services/governance/decision-audit.js';
import { applyContractGate } from '../src/services/governance/contract-gate.js';
import { RevocationRegistry } from '../src/services/governance/revocation-registry.js';

const NOW = 1_000_000;
const sign = hmacSignPort('gov-contract-test-key');
const hash = sha256Like();

function mk(over: Partial<PermissionContract> = {}): PermissionContract {
  return {
    id: 'c-1',
    capabilities: ['fs.read', 'fs.write', 'net.fetch', 'shell.exec'],
    constraints: {
      allowPaths: ['**'], denyPaths: [], allowHosts: ['**'], denyHosts: [],
      allowCmds: ['**'], denyCmds: [],
    },
    audience: 'sess:1',
    issuedAt: 0,
    expiresAt: NOW + 10_000,
    onBehalfOf: 'user:u1',
    depth: 0,
    revokeVersion: 0,
    ...over,
  };
}
const sigOf = (c: PermissionContract): string => sign.sign(canonicalPayload(c))!;

function callDecide(c: PermissionContract, capability: string, resource: string, over: { now?: number; audience?: string } = {}) {
  return decide(
    c,
    { capability: capability as never, resource, window: { now: over.now ?? NOW } },
    'digest-x',
    over.audience ?? c.audience,
  );
}
const kindOf = (d: Decision | DecisionError): string => (isDecisionError(d) ? `err:${d.code}` : d.kind);

describe('permission-contract：规范化载荷 / 有效期 / 验签', () => {
  it('canonicalPayload 与数组顺序无关（排序归一），任一字段变化即变', () => {
    const a = mk({ capabilities: ['fs.read', 'fs.write'] });
    const b = mk({ capabilities: ['fs.write', 'fs.read'] });
    expect(canonicalPayload(a)).toBe(canonicalPayload(b));
    expect(canonicalPayload(a)).not.toBe(canonicalPayload(mk({
      capabilities: ['fs.read', 'fs.write'],
      constraints: { ...a.constraints, denyPaths: ['secret.**'] },
    })));
  });

  it('audienceWithin 只认完全相等或点分段子域（裸前缀拒绝）', () => {
    expect(audienceWithin('app', 'app')).toBe(true);
    expect(audienceWithin('app.tool', 'app')).toBe(true);
    expect(audienceWithin('app2', 'app')).toBe(false);
    expect(audienceWithin('', 'app')).toBe(false);
    expect(audienceWithin('app', '')).toBe(false);
  });

  it('isActive：temporal 边界 + 撤销位 + depth 合法性（fail-closed）', () => {
    expect(isActive(mk(), NOW)).toBe(true);
    expect(isActive(mk(), NOW + 10_000)).toBe(false); // now >= expiresAt
    expect(isActive(mk(), -1)).toBe(false); // now < issuedAt
    expect(isActive(mk({ revokeVersion: 1 }), NOW)).toBe(false);
    expect(isActive(mk({ depth: -1 }), NOW)).toBe(false);
    expect(isActive(mk({ depth: MAX_DELEGATION_DEPTH + 1 }), NOW)).toBe(false);
    expect(isActive(mk(), Number.NaN)).toBe(false);
  });

  it('verify：真签过 → true；篡改 / 换签者 / 空签名 → false', () => {
    const c = mk();
    expect(verify(c, sigOf(c), sign)).toBe(true);
    expect(verify(mk({ capabilities: ['fs.read'], id: 'c-1' }), sigOf(c), sign)).toBe(false);
    expect(verify(c, sigOf(c), hmacSignPort('other-key'))).toBe(false);
    expect(verify(c, '', sign)).toBe(false);
    expect(verify(c, sigOf(revoke(c, sign)!.contract), sign)).toBe(false);
  });
});

describe('permission-contract：委托链只减不增', () => {
  const parent = mk({ capabilities: ['fs.read', 'fs.write'], audience: 'sess:1', expiresAt: NOW + 5000 });

  it('合法委托：深度+1、onBehalfOf 不变、能力/受众/有效期收窄、deny 并集', () => {
    const out = delegate(parent, {
      childId: 'child-1', capabilities: ['fs.read'],
      constraints: { denyPaths: ['secret.**'] }, audience: 'sess:1.sub', expiresAt: NOW + 99999,
    }, sign, NOW);
    expect(out).not.toBeNull();
    const c = out!.contract;
    expect(c.depth).toBe(1);
    expect(c.onBehalfOf).toBe('user:u1');
    expect(c.capabilities).toEqual(['fs.read']);
    expect(c.audience).toBe('sess:1.sub');
    expect(c.expiresAt).toBe(NOW + 5000); // 不晚于父
    expect(c.constraints.denyPaths).toEqual(['secret.**']);
    expect(verify(c, out!.signature, sign)).toBe(true);
  });

  it('越权委托一律 null：能力放大 / 受众放大 / 超深度 / 已过期', () => {
    const base = { childId: 'k', capabilities: ['fs.read'], constraints: {}, audience: 'sess:1.sub' };
    expect(delegate(parent, { ...base, capabilities: ['fs.write', 'net.fetch'] }, sign, NOW)).toBeNull();
    expect(delegate(parent, { ...base, audience: 'sess:2' }, sign, NOW)).toBeNull();
    expect(delegate({ ...parent, depth: MAX_DELEGATION_DEPTH }, base, sign, NOW)).toBeNull();
    expect(delegate(parent, { ...base, expiresAt: NOW - 1 }, sign, NOW)).toBeNull();
    expect(delegate(parent, { ...base, capabilities: ['other'] }, sign, NOW)).toBeNull();
  });

  it('R15-C3 allow 段级前缀收窄：父 ** 可收窄为 src.**；反向放大一律拒绝', () => {
    const narrowed = delegate(parent, {
      childId: 'k2', capabilities: ['fs.read'], constraints: { allowPaths: ['src.**'] }, audience: 'sess:1.sub',
    }, sign, NOW);
    expect(narrowed).not.toBeNull(); // 此前精确串比较 → null（只能借 denyPaths）
    expect(narrowed!.contract.constraints.allowPaths).toEqual(['src.**']);
    const same = delegate(parent, {
      childId: 'k3', capabilities: ['fs.read'], constraints: { allowPaths: ['**'] }, audience: 'sess:1.sub',
    }, sign, NOW);
    expect(same?.contract.constraints.allowPaths).toEqual(['**']);
    // 放大方向：父 src.** 下请求 ** / docs.** 必须拒绝；更窄的 src.a.** 允许
    const narrowParent = { ...parent, constraints: { ...parent.constraints, allowPaths: ['src.**'] } };
    expect(delegate(narrowParent, {
      childId: 'k4', capabilities: ['fs.read'], constraints: { allowPaths: ['**'] }, audience: 'sess:1.sub',
    }, sign, NOW)).toBeNull();
    expect(delegate(narrowParent, {
      childId: 'k5', capabilities: ['fs.read'], constraints: { allowPaths: ['docs.**'] }, audience: 'sess:1.sub',
    }, sign, NOW)).toBeNull();
    expect(delegate(narrowParent, {
      childId: 'k6', capabilities: ['fs.read'], constraints: { allowPaths: ['src.a.**'] }, audience: 'sess:1.sub',
    }, sign, NOW)).not.toBeNull();
    // 段级包含口径（与 decision-audit 的 segmentMatch/hostMatch/cmdMatch 同族）
    expect(pathPatternSubset('src.a.**', 'src.**')).toBe(true);
    expect(pathPatternSubset('**', 'src.**')).toBe(false);
    expect(pathPatternSubset('src', 'src.**')).toBe(false); // 父要求至少 2 段
    expect(hostPatternSubset('api.example.com', '*.example.com')).toBe(true);
    expect(hostPatternSubset('*.example.com', 'example.com')).toBe(false);
    expect(cmdPatternSubset('git status', 'git')).toBe(true);
    expect(cmdPatternSubset('gitx', 'git')).toBe(false);
  });
});

describe('decision-audit：段级匹配与统一决策点', () => {
  it('segmentMatch：末段 ** 吸收剩余段；中间 ** 当字面量；空输入拒绝', () => {
    expect(segmentMatch('a.**', 'a.b.c')).toBe(true);
    expect(segmentMatch('a.**', 'a')).toBe(false);
    expect(segmentMatch('a.*.c', 'a.b.c')).toBe(true);
    expect(segmentMatch('a.*.c', 'a.b.d')).toBe(false);
    expect(segmentMatch('a.**.c', 'a.b.c')).toBe(false);
    expect(segmentMatch('read', 'read.secret')).toBe(false);
    expect(segmentMatch('', 'a')).toBe(false);
    expect(segmentMatch('**', '')).toBe(false);
  });

  it('decide：allow / deny 覆盖 allow / 默认拒绝 / unknown / expired / audience / ask', () => {
    expect(kindOf(callDecide(mk(), 'fs.read', 'src.a'))).toBe('allow');
    const denied = mk({ constraints: { allowPaths: ['**'], denyPaths: ['secret.**'], allowHosts: [], denyHosts: [], allowCmds: [], denyCmds: [] } });
    expect(kindOf(callDecide(denied, 'fs.read', 'secret.keep'))).toBe('deny');
    const narrow = mk({ constraints: { allowPaths: ['src.**'], denyPaths: [], allowHosts: [], denyHosts: [], allowCmds: [], denyCmds: [] } });
    expect(kindOf(callDecide(narrow, 'fs.read', 'docs.a'))).toBe('deny');
    expect(kindOf(callDecide(mk(), 'other', 'a'))).toBe('err:UNKNOWN_CAPABILITY');
    expect(kindOf(callDecide(mk(), 'fs.read', 'a', { now: NOW + 99_999 }))).toBe('err:EXPIRED');
    expect(kindOf(callDecide(mk(), 'fs.read', 'a', { audience: 'sess:2' }))).toBe('err:AUDIENCE_MISMATCH');
    expect(kindOf(callDecide(mk(), 'shell.exec', 'git status'))).toBe('ask');
    expect(kindOf(callDecide(mk(), 'fs.write', 'src.delete'))).toBe('ask');
  });

  it('R15-C5 needsAsk 段级 delete 匹配：src.delete 进审批档，src.deleted / notes.delete-me 不再误报', () => {
    expect(kindOf(callDecide(mk(), 'fs.write', 'src.delete'))).toBe('ask');
    expect(kindOf(callDecide(mk(), 'fs.write', 'src.delete.file'))).toBe('ask');
    expect(kindOf(callDecide(mk(), 'fs.write', 'src.deleted'))).toBe('allow'); // 此前 includes('delete') → ask
    expect(kindOf(callDecide(mk(), 'fs.write', 'notes.delete-me'))).toBe('allow'); // 此前 → ask
  });

  it('R12-C1：net.fetch 执行 allowHosts/denyHosts（此前只查 paths → 命中 deny 仍 allow）', () => {
    const denyHost = mk({ constraints: { allowPaths: ['**'], denyPaths: [], allowHosts: ['**'], denyHosts: ['evil.com'], allowCmds: [], denyCmds: [] } });
    expect(kindOf(callDecide(denyHost, 'net.fetch', 'evil.com.a.b'))).toBe('deny');
    expect(kindOf(callDecide(denyHost, 'net.fetch', 'good.com.a'))).toBe('allow');
    const allowHost = mk({ constraints: { allowPaths: ['**'], denyPaths: [], allowHosts: ['*.example.com'], denyHosts: [], allowCmds: [], denyCmds: [] } });
    expect(kindOf(callDecide(allowHost, 'net.fetch', 'api.example.com.v1'))).toBe('allow');
    expect(kindOf(callDecide(allowHost, 'net.fetch', 'evil.com.a'))).toBe('deny');
  });

  it('R12-C1：shell.exec 执行 allowCmds/denyCmds（此前命中 deny 仍 ask）', () => {
    const denyCmd = mk({ constraints: { allowPaths: ['**'], denyPaths: [], allowHosts: [], denyHosts: [], allowCmds: ['**'], denyCmds: ['rm -rf'] } });
    expect(kindOf(callDecide(denyCmd, 'shell.exec', 'rm -rf '))).toBe('deny');
    expect(kindOf(callDecide(denyCmd, 'shell.exec', 'git status'))).toBe('ask');
    const allowCmd = mk({ constraints: { allowPaths: ['**'], denyPaths: [], allowHosts: [], denyHosts: [], allowCmds: ['git'], denyCmds: [] } });
    expect(kindOf(callDecide(allowCmd, 'shell.exec', 'git status'))).toBe('ask');
    expect(kindOf(callDecide(allowCmd, 'shell.exec', 'node x.js'))).toBe('deny');
  });

  it('R12-C1 兼容：默认根契约（三表全 **）行为不变', () => {
    const root = mk();
    expect(kindOf(callDecide(root, 'net.fetch', 'example.com.a'))).toBe('allow');
    expect(kindOf(callDecide(root, 'shell.exec', 'any cmd'))).toBe('ask');
    expect(kindOf(callDecide(root, 'fs.read', 'a.b'))).toBe('allow');
  });

  it('R12-C2：畸形契约返回结构化 INVALID_REQUEST（此前 TypeError 直抛）', () => {
    const badCaps = mk({ capabilities: undefined as never });
    const r1 = callDecide(badCaps, 'fs.read', 'a');
    expect(isDecisionError(r1)).toBe(true);
    expect((r1 as DecisionError).code).toBe('INVALID_REQUEST');
    const badConstraints = mk({ constraints: { allowPaths: ['**'] } as never });
    const r2 = callDecide(badConstraints, 'fs.read', 'a');
    expect(isDecisionError(r2)).toBe(true);
    expect((r2 as DecisionError).code).toBe('INVALID_REQUEST');
  });
});

describe('decision-audit：证据链 + contract-gate', () => {
  it('appendEvidence / verifyChain：串联自洽、篡改即断、摘要不符即断', () => {
    const d = callDecide(mk(), 'fs.read', 'src.a') as Decision;
    const e0 = appendEvidence(null, d, 1, hash);
    const e1 = appendEvidence(e0, d, 2, hash);
    expect(verifyChain([e0, e1], d.contractDigest, hash)).toBe(true);
    expect(verifyChain([e0, { ...e1, hash: 'deadbeef' }], d.contractDigest, hash)).toBe(false);
    expect(verifyChain([e0, e1], 'other-digest', hash)).toBe(false);
    expect(verifyChain([e1], d.contractDigest, hash)).toBe(false); // seq 不连续
  });

  it('applyContractGate：无 ctx 透传；验签/有效期/撤销/决策任一失败 → CONTRACT_DENIED', () => {
    const c = mk();
    const base = { ok: true as const };
    expect(applyContractGate(base)).toBe(base);
    const ctx = (over: Record<string, unknown> = {}) => ({
      contract: c, signature: sigOf(c), sign, hash, audience: c.audience, now: NOW,
      request: { capability: 'fs.read' as const, resource: 'src.a', window: { now: NOW } }, ...over,
    });
    expect(applyContractGate(base, ctx())).toBe(base);
    const badSig = applyContractGate(base, ctx({ signature: 'nope' })) as { ok: boolean; code: string };
    expect(badSig.ok).toBe(false);
    expect(badSig.code).toBe('CONTRACT_DENIED');
    expect((applyContractGate(base, ctx({ now: NOW + 99_999 })) as { reason?: string }).reason).toBe('inactive');
    const askCtx = ctx({ request: { capability: 'shell.exec' as const, resource: 'git status', window: { now: NOW } } });
    expect((applyContractGate(base, askCtx) as { ok: boolean }).ok).toBe(false); // ask 不静默放行
    const reg = new RevocationRegistry(sign);
    reg.register(c.id, c.onBehalfOf, null);
    expect(applyContractGate(base, ctx({ registry: reg }))).toBe(base);
    reg.revoke(c.id, 1);
    expect((applyContractGate(base, ctx({ registry: reg })) as { reason?: string }).reason).toBe('revoked');
  });
});
