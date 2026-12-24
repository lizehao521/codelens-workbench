/**
 * 轮 12 · 治理层判据（会话谱系/编排 + 资源记忆 + 编排装配闸）。
 *
 * 测试目的：钉住 A-13 的可测面 —— Kahn 去重/环检测、running 集维护、steer 先中断后
 * resume、advanceOrchestration 自带终止保障、资源装配预算/溯源/显式 dropped、写入门控、
 * 按层隔离检索；并覆盖 R12-C5（narrowSandbox 等级比较反向：strict 可被降级为 permissive，
 * 且未知 profile 被当最严格放行 → 现在只许更严 + 未知 fail-closed）。
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/governance-orchestration.test.ts
 */
import { describe, expect, it } from 'vitest';
import {
  advanceOrchestration, defaultGovernance, forkThread, interruptThread, resumeThread, startThread,
  steerThread, topoSortDAG, type Thread, type ThreadManagerState,
} from '../src/services/governance/orchestration.js';
import {
  assemble, distill, markFalsified, resolveConflict, retrieveWithBudget, writeGate,
  type MemoryTier, type Observation, type ResourceDescriptor,
} from '../src/services/governance/resource-memory.js';
import {
  assertDAG, assembleResources, governancePort, retrieveMemory, skillResourceDescriptors,
} from '../src/services/governance/orchestration-gate.js';

const freshState = (): ThreadManagerState => ({ active: new Map(), turns: new Map(), running: new Set() });
const mkThread = (id: string, metadata: Record<string, unknown> = {}): Thread =>
  ({ id, createdAt: 0, updatedAt: 0, metadata });

describe('orchestration：谱系状态机与终止保障', () => {
  it('topoSortDAG：重复边去重（入度不重复计）；有环抛错', () => {
    expect(topoSortDAG(['a', 'b', 'c'], [['a', 'b'], ['a', 'b'], ['b', 'c']])).toEqual(['a', 'b', 'c']);
    expect(() => topoSortDAG(['a', 'b'], [['a', 'b'], ['b', 'a']])).toThrow(/Cycle detected/);
  });

  it('R15-C4 topoSortDAG：引用未知节点的边 fail-closed 抛 Unknown node（此前 adj.get(u)! TypeError）', () => {
    expect(() => topoSortDAG(['a'], [['a', 'b']])).toThrow(/Unknown node/);
    expect(() => topoSortDAG(['a'], [['x', 'a']])).toThrow(/Unknown node/);
  });

  it('start/resume/interrupt/steer：running 集随生命周期维护（不留死写入）', () => {
    const s = freshState();
    startThread(s, mkThread('t1'));
    expect(() => startThread(s, mkThread('t1'))).toThrow(/Thread exists/);
    const turn = resumeThread(s, 't1', 'react', { n: 0 });
    expect(turn.status).toBe('running');
    expect(s.running.has('t1')).toBe(true);
    const steered = steerThread(s, 't1', { n: 1 });
    expect(turn.status).toBe('interrupted'); // 旧 turn 先中断
    expect(steered.status).toBe('running');
    expect(s.running.has('t1')).toBe(true);
    const itd = interruptThread(s, 't1');
    expect(itd?.status).toBe('interrupted');
    expect(s.running.has('t1')).toBe(false);
    expect(() => resumeThread(s, 'nope', 'react', {})).toThrow(/Thread not found/);
  });

  it('advanceOrchestration：done → turn done；step 不收敛时内置 maxSteps 终止（aborted）', async () => {
    const s = freshState();
    startThread(s, mkThread('t2'));
    const turn = resumeThread(s, 't2', 'react', 0);
    const step = async (ctx: unknown, i: number) => ({
      nextCtx: (ctx as number) + 1, done: i === 1, items: [{ id: `i${i}`, turnId: turn.id, kind: 'thought', payload: null, timestamp: i }],
    });
    const r = await advanceOrchestration(turn, step as never, { maxSteps: 5 });
    expect(r.reason).toBe('done');
    expect(turn.status).toBe('done');
    expect(turn.items).toHaveLength(2);
    const s2 = freshState();
    startThread(s2, mkThread('t3'));
    const t2 = resumeThread(s2, 't3', 'react', 0);
    const never = async () => ({ nextCtx: 0, done: false, items: [] });
    const r2 = await advanceOrchestration(t2, never as never, { maxSteps: 2 });
    expect(r2.reason).toBe('budget_exhausted');
    expect(t2.status).toBe('aborted');
  });

  it('默认治理端口：权限只减不增；R12-C5 沙箱只许更严且未知 profile fail-closed', () => {
    expect(defaultGovernance.narrowPermissions(['fs.read', 'fs.write'], ['fs.read'])).toEqual(['fs.read']);
    expect(defaultGovernance.narrowPermissions(['fs.read'], ['fs.read', 'shell.exec'])).toBeNull();
    expect(defaultGovernance.narrowSandbox('strict', 'strict')).toBe('strict');
    expect(defaultGovernance.narrowSandbox('strict', 'permissive')).toBe('strict'); // 此前返回 permissive（降级）
    expect(defaultGovernance.narrowSandbox('permissive', 'strict')).toBe('strict'); // 允许更严
    expect(defaultGovernance.narrowSandbox('strict', 'totally-bogus')).toBeNull(); // 此前当最严格放行
    expect(defaultGovernance.narrowSandbox('bogus', 'strict')).toBeNull();
  });

  it('forkThread：父 strict 下请求更松/未知 → 收窄或拒绝；越权权限 → 拒绝', () => {
    const s = freshState();
    s.active.set('p', mkThread('p', { permissions: ['fs.read'], sandbox: 'strict' }));
    s.turns.set('p', []);
    const child = forkThread(s, 'p', { childThreadId: 'k1', inheritPermissions: ['fs.read'], sandboxProfile: 'permissive' });
    expect(child.metadata.sandbox).toBe('strict');
    expect(child.parentId).toBe('p');
    expect(() => forkThread(s, 'p', { childThreadId: 'k2', inheritPermissions: ['fs.read'], sandboxProfile: 'bogus' }))
      .toThrow(/Fork escalates privileges/);
    expect(() => forkThread(s, 'p', { childThreadId: 'k3', inheritPermissions: ['fs.write'], sandboxProfile: 'strict' }))
      .toThrow(/Fork escalates privileges/);
  });
});

describe('resource-memory：装配 / 门控 / 提炼 / 冲突 / 检索', () => {
  const rd = (kind: ResourceDescriptor['kind'], path: string, tokens: number): ResourceDescriptor =>
    ({ kind, path, content: `c:${path}`, tokens, sourceId: `src:${path}` });

  it('assemble：预算裁剪显式 dropped、provenance 溯源、同输入顺序无关', () => {
    const list = [rd('system', 's', 10), rd('skill', 'b', 20), rd('skill', 'a', 20), rd('exemplar', 'e', 5)];
    const full = assemble(list, 100);
    expect(full.totalTokens).toBe(55);
    expect(full.dropped).toEqual([]);
    expect(full.skills.map((x) => x.path)).toEqual(['a', 'b']);
    expect(full.provenance.get('src:a')).toBe('a');
    const cut = assemble(list, 30);
    expect(cut.totalTokens).toBeLessThanOrEqual(30);
    expect(cut.dropped.length).toBeGreaterThan(0);
    expect(assemble([...list].reverse(), 100).totalTokens).toBe(full.totalTokens);
  });

  it('writeGate：太短/不可信 → 拒；≥3 个独立来源才接受（同源重复无效）', () => {
    const text = '用户偏好：回答应当简洁并给出处，避免冗长表格。';
    expect(writeGate({ text: '短', sourceId: 's1', at: 1 }, new Map(), 'semantic').allow).toBe(false);
    const key = text.replace(/\s+/g, '').slice(0, 120);
    const two = [{ text, sourceId: 's1', at: 1 }, { text, sourceId: 's2', at: 2 }];
    const sameSource = [{ text, sourceId: 's1', at: 1 }, { text, sourceId: 's1', at: 2 }];
    const v1 = writeGate({ text, sourceId: 's3', at: 3 }, new Map([[key, sameSource]]), 'semantic');
    expect(v1.allow).toBe(false); // 同源重复只算 1 个来源（共 2 个）< 3
    expect(v1.reason).toBe('insufficient-independent-sources');
    const v2 = writeGate({ text, sourceId: 's3', at: 3 }, new Map([[key, two]]), 'semantic');
    expect(v2.allow).toBe(true);
    expect(v2.evidenceCount).toBe(3);
    const odd = '这是一段应该不会命中语义前缀的普通描述文本内容';
    expect(writeGate({ text: odd, sourceId: 's1', at: 1 }, new Map(), 'semantic').reason).toBe('not-plausible');
  });

  it('distill：独立来源 <3 不提炼；跨源高频词产出；resolveConflict 可信度优先其次时间', () => {
    expect(distill([{ text: 'alpha beta', sourceId: 's1', at: 1 }])).toBe('');
    const obs: Observation[] = [
      { text: 'alpha beta', sourceId: 's1', at: 1 }, { text: 'alpha beta', sourceId: 's2', at: 2 },
      { text: 'alpha beta', sourceId: 's3', at: 3 },
    ];
    const out = distill(obs);
    expect(out).toContain('alpha');
    expect(out).toContain('beta');
    const base = { existing: 'a', incoming: 'b', tier: 'semantic' as const, existingAt: 1, incomingAt: 2, existingTrust: 0.5, incomingTrust: 0.5 };
    expect(resolveConflict(base).resolution).toBe('replace'); // 同可信度 → 新者胜
    expect(resolveConflict({ ...base, incomingTrust: 0.9 }).resolution).toBe('replace');
    expect(resolveConflict({ ...base, existingTrust: 0.9 }).resolution).toBe('keep-existing');
    expect(resolveConflict({ ...base, incoming: 'a' }).resolution).toBe('keep-existing');
  });

  it('retrieveWithBudget：每层独立预算（procedural 不吃 semantic 配额）；markFalsified 彻底移除', () => {
    const store = new Map<MemoryTier, string[]>([
      ['procedural', ['alpha p1', 'alpha p2', 'alpha p3']],
      ['semantic', ['alpha s1']],
      ['episodic', ['alpha e1']],
    ]);
    const budget = { maxTokens: 40, tierWeights: { procedural: 0.5, semantic: 0.5, episodic: 0 } };
    expect(retrieveWithBudget('alpha', store, budget)).toEqual(['alpha p1', 'alpha p2', 'alpha s1']);
    expect(markFalsified(store, 'procedural', 'alpha p1')).toBe(1);
    expect(store.get('procedural')).toEqual(['alpha p2', 'alpha p3']);
  });

  it('R15-C2 超预算条跳过而非截断：同层后续更短命中仍可达（此前 break 饿死）', () => {
    const store = new Map<MemoryTier, string[]>([
      ['procedural', ['x'.repeat(100), 'alpha short']],
    ]);
    const budget = { maxTokens: 40, tierWeights: { procedural: 1, semantic: 0, episodic: 0 } };
    // 修复前：首条 100 字 > limit(40) → break → 'alpha short' 永不可达（返回 []）。
    expect(retrieveWithBudget('alpha', store, budget)).toEqual(['alpha short']);
  });
});

describe('orchestration-gate：薄装配层', () => {
  it('assertDAG / governancePort / assembleResources / retrieveMemory / skillResourceDescriptors', () => {
    expect(assertDAG(['a', 'b'], [['a', 'b']])).toEqual(['a', 'b']);
    expect(governancePort()).toBe(defaultGovernance);
    const bundle = assembleResources([{ kind: 'skill', path: 'skill:x', content: 'c', tokens: 2, sourceId: 'x' }], 10);
    expect(bundle.totalTokens).toBe(2);
    expect(retrieveMemory('alpha', new Map([['semantic', ['alpha s']]]), {
      maxTokens: 10, tierWeights: { procedural: 1, semantic: 1, episodic: 1 },
    })).toEqual(['alpha s']);
    const descs = skillResourceDescriptors([{ name: 's1', description: '说明', steps: ['做法一', '做法二'] }]);
    expect(descs[0]).toMatchObject({ kind: 'skill', path: 'skill:s1', sourceId: 's1' });
    expect(descs[0]!.content).toContain('1. 做法一');
    expect(descs[0]!.tokens).toBeGreaterThanOrEqual(1);
  });
});
