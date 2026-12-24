/**
 * 轮 12 · 治理层判据（撤销登记簿 + 契约权威装配层）。
 *
 * 测试目的：钉住「撤销 = 签名者指纹 + 版本单调 + 级联 + 未登记 fail-closed」四条语义，
 * 以及装配层门面（issueRoot / gateFor / revokeSession / delegateFor）的撤销一致性。
 * 覆盖 R12-C3（撤销后不得再派生）与 R12-C4（环路级联不得栈溢出）。
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/governance-revocation.test.ts
 */
import { describe, expect, it } from 'vitest';
import { canonicalPayload, type PermissionContract } from '../src/services/governance/permission-contract.js';
import { hmacSignPort } from '../src/services/governance/decision-audit.js';
import { RevocationRegistry } from '../src/services/governance/revocation-registry.js';
import { ContractAuthority, toolToCapability, toolToResource } from '../src/services/governance/contract-authority.js';

const sign = hmacSignPort('gov-revocation-test-key');
const other = hmacSignPort('attacker-key');

function mkContract(over: Partial<PermissionContract> = {}): PermissionContract {
  return {
    id: 'c-1', capabilities: ['fs.read'],
    constraints: { allowPaths: ['**'], denyPaths: [], allowHosts: [], denyHosts: [], allowCmds: [], denyCmds: [] },
    audience: 'sess:1', issuedAt: 0, expiresAt: 9_999_999_999_999,
    onBehalfOf: 'user:u', depth: 0, revokeVersion: 0, ...over,
  };
}

describe('RevocationRegistry：fail-closed / 单调 / 指纹 / 级联', () => {
  it('未登记 / 非法参数 → isRevoked true（未登记即不可信）', () => {
    const reg = new RevocationRegistry(sign);
    expect(reg.isRevoked('missing', 0)).toBe(true);
    expect(reg.isRevoked('', 0)).toBe(true);
    expect(reg.isRevoked('x', 1.5)).toBe(true);
    expect(reg.versionOf('missing')).toBe(-1);
  });

  it('登记后未撤销 → false；撤销版本号只增不减；更高版本视为未撤销', () => {
    const reg = new RevocationRegistry(sign);
    reg.register('c-1', 'user:u', null);
    expect(reg.isRevoked('c-1', 0)).toBe(false);
    expect(reg.size).toBe(1);
    expect(reg.revoke('c-1', 1)).toBe(true);
    expect(reg.versionOf('c-1')).toBe(1);
    expect(reg.isRevoked('c-1', 0)).toBe(true);
    expect(reg.isRevoked('c-1', 1)).toBe(true);
    expect(reg.isRevoked('c-1', 2)).toBe(false);
    expect(reg.revoke('c-1', 1)).toBe(false); // 同版本忽略（单调）
    expect(reg.revoke('c-1', 0)).toBe(false); // 降级忽略
  });

  it('非服务端签名者（指纹不符）无法撤销；未登记 id 无法撤销', () => {
    const reg = new RevocationRegistry(sign);
    reg.register('c-1', 'user:u', null);
    expect(reg.revoke('c-1', 1, other)).toBe(false);
    expect(reg.versionOf('c-1')).toBe(0);
    expect(reg.revoke('nope', 1)).toBe(false);
  });

  it('级联撤销：根撤销把后代版本一并抬到同一版本', () => {
    const reg = new RevocationRegistry(sign);
    reg.register('root', 'user:u', null);
    reg.register('child', 'user:u', 'root');
    reg.register('grand', 'user:u', 'child');
    expect(reg.revoke('root', 1)).toBe(true);
    expect(reg.versionOf('child')).toBe(1);
    expect(reg.versionOf('grand')).toBe(1);
    expect(reg.isRevoked('child', 0)).toBe(true);
    expect(reg.isRevoked('grand', 0)).toBe(true);
  });

  it('registerFromContract：真签登记 / 伪签拒绝（未验签不得入簿）', () => {
    const reg = new RevocationRegistry(sign);
    const c = mkContract({ id: 'c-sig' });
    expect(reg.registerFromContract(c, other.sign(canonicalPayload(c))!, null)).toBe(false);
    expect(reg.size).toBe(0);
    expect(reg.registerFromContract(c, sign.sign(canonicalPayload(c))!, null)).toBe(true);
    expect(reg.isRevoked('c-sig', 0)).toBe(false);
  });

  it('R12-C4：自环/成环的 rootId 图，revoke 不得栈溢出且仍语义正确', () => {
    const self = new RevocationRegistry(sign);
    self.register('a', 'u', 'a');
    expect(() => self.revoke('a', 1)).not.toThrow();
    expect(self.isRevoked('a', 0)).toBe(true);
    const cycle = new RevocationRegistry(sign);
    cycle.register('x', 'u', 'y');
    cycle.register('y', 'u', 'x');
    expect(() => cycle.revoke('x', 2)).not.toThrow();
    expect(cycle.isRevoked('x', 0)).toBe(true);
    expect(cycle.isRevoked('y', 0)).toBe(true);
  });
});

describe('ContractAuthority：装配层门面', () => {
  it('toolToCapability 精确映射（带点内置工具不被误判为 mcp）', () => {
    expect(toolToCapability('fs.read')).toBe('fs.read');
    expect(toolToCapability('fs.list')).toBe('fs.read');
    expect(toolToCapability('sys.exec')).toBe('shell.exec');
    expect(toolToCapability('http.request')).toBe('net.fetch');
    expect(toolToCapability('mcp__server__tool')).toBe('mcp.call');
    expect(toolToCapability('unknown.tool')).toBe('other');
  });

  it('toolToResource 归一化：路径分段 / URL 去协议 / 命令 / 空资源退化工具名', () => {
    expect(toolToResource('fs.read', { path: 'src/app.ts' })).toBe('src.app.ts');
    expect(toolToResource('http.request', { url: 'https://api.example.com/v1/x' })).toBe('api.example.com.v1.x');
    expect(toolToResource('sys.exec', { command: 'rm -rf /' })).toBe('rm -rf ');
    expect(toolToResource('agent.verify', {})).toBe('agent.verify');
  });

  it('未签发会话 gateFor → undefined；签发后可产出契约上下文', () => {
    const ca = new ContractAuthority({ signer: sign });
    expect(ca.hasContract('s1')).toBe(false);
    expect(ca.gateFor('s1', 'fs.read', { path: 'a' })).toBeUndefined();
    ca.issueRoot('s1');
    expect(ca.hasContract('s1')).toBe(true);
    const ctx = ca.gateFor('s1', 'fs.read', { path: 'README.md' }, 1000)!;
    expect(ctx.contract.id).toBe('root:s1');
    expect(ctx.request.capability).toBe('fs.read');
    expect(ctx.request.resource).toBe('README.md');
    expect(ctx.contractDigest.length).toBeGreaterThan(0);
    expect(ctx.signature.length).toBeGreaterThan(0);
  });

  it('revokeSession：登记簿生效（契约闸据此拒绝）；未知会话返回 false', () => {
    const ca = new ContractAuthority({ signer: sign });
    const { contract } = ca.issueRoot('s2');
    expect(ca.revocations.isRevoked(contract.id, 0)).toBe(false);
    expect(ca.revokeSession('s2')).toBe(true);
    expect(ca.revocations.isRevoked(contract.id, 0)).toBe(true);
    expect(ca.revokeSession('missing')).toBe(false);
  });

  it('R12-C3：撤销之后不得再派生子契约（撤销前正常派生）', () => {
    const ca = new ContractAuthority({ signer: sign });
    const { contract } = ca.issueRoot('s3');
    const audience = contract.audience + '.sub';
    const before = ca.delegateFor('s3', { childId: 'child-1', capabilities: ['fs.read'], constraints: {}, audience });
    expect(before).not.toBeNull();
    expect(before!.contract.depth).toBe(1);
    expect(before!.contract.onBehalfOf).toBe(contract.onBehalfOf);
    expect(ca.revokeSession('s3')).toBe(true);
    const after = ca.delegateFor('s3', { childId: 'child-2', capabilities: ['fs.read'], constraints: {}, audience });
    expect(after).toBeNull();
  });

  it('R12-C4：delegateFor(childId === 根 id) 构造自环后 revokeSession 不栈溢出', () => {
    const ca = new ContractAuthority({ signer: sign });
    const { contract } = ca.issueRoot('s4');
    const derived = ca.delegateFor('s4', {
      childId: contract.id, capabilities: ['fs.read'], constraints: {}, audience: contract.audience + '.sub',
    });
    expect(derived).not.toBeNull();
    expect(() => ca.revokeSession('s4')).not.toThrow();
  });
});
