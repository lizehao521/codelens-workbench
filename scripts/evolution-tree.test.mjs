/**
 * evolution-tree.test.mjs — T-09 共享契约对抗验收（Review-B / M2 批次3）
 * 仅依赖 ./evolution-tree.mjs 的公开导出，不假设其内部实现。
 *   node --test scripts/evolution-tree.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeFit, validateTree, addNode, renderTree } from './evolution-tree.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, 'evolution-tree.mjs');
const ROOT = resolve(HERE, '..');

/** 契约参考实现：独立计算期望 fit，避免用被测实现自证。 */
function refFit({ passed, failed, skipped = 0 }) {
  const total = passed + failed + skipped;
  if (total === 0) return 0;
  return Math.max(0, Math.min(100, Math.round(((passed - failed * 2) / total) * 1000) / 10));
}

function nodeOf(id, label, branch, parent, passed, failed, skipped = 0) {
  return { id, label, fit: refFit({ passed, failed, skipped }), branch, parent, passed, failed, skipped,
    createdAt: '2026-12-30T00:00:00.000Z', evidence: `evidence:${id}` };
}

/** 合法基线：seed + 2 子节点，含 graft:AxB 与 prune-recover，frontier 指向末节点。 */
function validTree() {
  return { version: 1, frontier: 'c2', nodes: [
    nodeOf('seed', 'Seed-node', 'seed', null, 8, 0),
    nodeOf('c1', 'Graft-child', 'graft:AxB', 'seed', 2, 1),
    nodeOf('c2', 'Recover-child', 'prune-recover', 'seed', 3, 1),
  ] };
}

function mutant(mutate) {
  const t = validTree();
  mutate(t);
  return t;
}

function assertRejected(tree, what) {
  const errors = validateTree(tree);
  assert.ok(Array.isArray(errors) && errors.length > 0, `${what}: 必须返回非空错误数组`);
}

test('computeFit: 100 / 25 / 下限 clamp / total=0', () => {
  assert.equal(computeFit({ passed: 8, failed: 0 }), 100);
  assert.equal(computeFit({ passed: 3, failed: 1 }), 25);
  assert.equal(computeFit({ passed: 1, failed: 2 }), 0);
  assert.equal(computeFit({ passed: 0, failed: 0 }), 0);
});

test('computeFit: skipped 计入分母且保留一位小数', () => {
  assert.equal(computeFit({ passed: 3, failed: 1, skipped: 4 }), 12.5);
  assert.equal(computeFit({ passed: 1, failed: 0, skipped: 2 }), 33.3);
  assert.equal(computeFit({ passed: 0, failed: 0, skipped: 9 }), 0);
});

test('validateTree: 合法树（seed + 2 子节点，含 graft:AxB 与 prune-recover）→ []', () => {
  assert.deepStrictEqual(validateTree(validTree()), []);
});

test('validateTree 拒绝伪造 fit', () => {
  assertRejected(mutant(t => { t.nodes[2].fit = 99; }), '伪造 fit');
});

test('validateTree 拒绝重复 id', () => {
  assertRejected(mutant(t => { t.nodes[2].id = 'c1'; }), '重复 id');
});

test('validateTree 拒绝悬空 parent', () => {
  assertRejected(mutant(t => { t.nodes[2].parent = 'ghost'; }), '悬空 parent');
});

test('validateTree 拒绝自父', () => {
  assertRejected(mutant(t => { t.nodes[1].parent = 'c1'; }), '自父');
});

test('validateTree 拒绝环（c1 ↔ c2）', () => {
  assertRejected(mutant(t => { t.nodes[1].parent = 'c2'; t.nodes[2].parent = 'c1'; }), '环');
});

test('validateTree 拒绝两个 seed', () => {
  assertRejected(mutant(t => { t.nodes[1].branch = 'seed'; t.nodes[1].parent = null; }), '两个 seed');
});

test('validateTree 拒绝无 seed', () => {
  assertRejected(mutant(t => { t.nodes[0].branch = 'frontier-grow'; }), '无 seed');
});

test('validateTree 拒绝非法 branch', () => {
  for (const bad of ['mutate:x', 'graft:A*B', 'graft:A xB', '']) {
    assertRejected(mutant(t => { t.nodes[1].branch = bad; }), `非法 branch: ${bad}`);
  }
});

test('validateTree 拒绝 frontier 不在 nodes', () => {
  assertRejected(mutant(t => { t.frontier = 'ghost'; }), 'frontier 不在 nodes');
});

test('validateTree 拒绝 frontier 非单指针（数组）', () => {
  assertRejected(mutant(t => { t.frontier = ['c1', 'c2']; }), 'frontier 非单指针');
});

test('validateTree 拒绝 version≠1', () => {
  assertRejected(mutant(t => { t.version = 2; }), 'version≠1');
});

test('validateTree 拒绝负计数', () => {
  assertRejected(mutant(t => {
    t.nodes[2].failed = -1;
    t.nodes[2].fit = refFit(t.nodes[2]);
  }), '负计数');
});

test('validateTree 拒绝非整数计数', () => {
  assertRejected(mutant(t => {
    t.nodes[2].passed = 1.5;
    t.nodes[2].fit = refFit(t.nodes[2]);
  }), '非整数计数');
});

const growInput = { id: 'c3', label: 'Grow-child', branch: 'frontier-grow', parent: 'c2',
  passed: 3, failed: 1, skipped: 0, evidence: 'evidence:c3',
  createdAt: '2026-12-30T01:00:00.000Z' };

test('addNode: 不可变性（原树 frontier 与 nodes 不变）', () => {
  const before = validTree();
  const snapshot = structuredClone(before);
  const next = addNode(before, growInput);
  assert.notStrictEqual(next, before);
  assert.notStrictEqual(next.nodes, before.nodes);
  assert.deepStrictEqual(before, snapshot);
  assert.equal(next.nodes.length, before.nodes.length + 1);
  assert.deepStrictEqual(validateTree(next), []);
});

test('addNode: frontier 更新为 input.id', () => {
  const next = addNode(validTree(), growInput);
  assert.equal(next.frontier, 'c3');
  assert.equal(next.nodes.at(-1).parent, 'c2');
  assert.deepStrictEqual(validateTree(next), []);
});

test('addNode: 拒绝重复 id', () => {
  assert.throws(() => addNode(validTree(), { ...growInput, id: 'c1' }));
});

test('addNode: 拒绝悬空 parent', () => {
  assert.throws(() => addNode(validTree(), { ...growInput, parent: 'ghost' }));
});

test('addNode: 拒绝非法 branch', () => {
  assert.throws(() => addNode(validTree(), { ...growInput, branch: 'mutate:x' }));
});

test('addNode: 拒绝缺少必需字段', () => {
  assert.throws(() => addNode(validTree(), { id: 'c3', label: 'incomplete' }));
});

test('addNode: 自动计算 fit（忽略输入伪造 fit）', () => {
  const next = addNode(validTree(), {
    ...growInput, id: 'c4', passed: 3, failed: 1, skipped: 4, fit: 100,
  });
  const added = next.nodes.find(n => n.id === 'c4');
  assert.ok(added);
  assert.equal(added.fit, 12.5);
  assert.deepStrictEqual(validateTree(next), []);
});

test('renderTree: 含 ROOT、子节点、fit 数值与 ← FRONTIER 标记', () => {
  const out = renderTree(validTree());
  assert.equal(typeof out, 'string');
  assert.match(out, /ROOT/);
  assert.match(out, /c1|Graft-child/);
  assert.match(out, /c2|Recover-child/);
  assert.match(out, /100/);
  assert.match(out, /25/);
  const frontierLines = out.split(/\r?\n/).filter(l => l.includes('← FRONTIER'));
  assert.equal(frontierLines.length, 1, 'FRONTIER 标记应只出现一次');
  assert.match(frontierLines[0], /c2|Recover-child/);
  assert.match(frontierLines[0], /25/);
});

// CLI 子进程集成（临时目录，绝不触碰仓库 docs/evolution/）
test('CLI 集成：init → add → check → render（临时目录）', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'evolution-tree-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'tree.json');
  const run = (...args) => execFileSync(process.execPath, [SCRIPT, ...args],
    { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

  run('init', '--out', file);
  const initTree = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepStrictEqual(validateTree(initTree), []);
  const seedId = initTree.nodes[0].id;

  run('add', '--in', file, '--out', file, '--id', 'cli-c1', '--label', 'CLI-child',
    '--branch', 'frontier-grow', '--parent', seedId, '--passed', '3', '--failed', '1');
  const addedTree = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(addedTree.frontier, 'cli-c1');
  assert.deepStrictEqual(validateTree(addedTree), []);

  assert.match(run('check', '--in', file), /^PASS: 2 nodes, frontier=cli-c1$/m);
  const rendered = run('render', '--in', file);
  assert.match(rendered, /ROOT/);
  assert.match(rendered, /← FRONTIER/);
});

test('addNode: 拒绝 seed 分支与非 seed 零改动空节点', () => {
  assert.throws(() => addNode(validTree(), { ...growInput, branch: 'seed', parent: null }));
  assert.throws(() => addNode(validTree(), { ...growInput, passed: 0, failed: 0, skipped: 0 }));
});

test('validateTree: 补漏破坏夹具（空表 / seed 父 / 非 seed 空父 / skipped / graft 边界）', () => {
  assertRejected({ ...validTree(), nodes: [] });
  const t = validTree();
  t.nodes[0].parent = 'c1';
  assertRejected(t);
  const t2 = validTree();
  t2.nodes[1].parent = null;
  assertRejected(t2);
  const t3 = validTree();
  t3.nodes[1].skipped = -1;
  assertRejected(t3);
  const t4 = validTree();
  t4.nodes[1].skipped = 1.5;
  assertRejected(t4);
  for (const bad of ['graft:Ax', 'graft:xB', 'graft:AxxB']) {
    const t5 = validTree();
    t5.nodes[1].branch = bad;
    assertRejected(t5);
  }
});

test('renderTree: 非法树抛错而非静默丢节点', () => {
  const broken = validTree();
  broken.frontier = 'ghost';
  assert.throws(() => renderTree(broken));
});

test('CLI: --in 与 --out 不一致时拒绝（防读 A 写 B）', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'evolution-tree-mismatch-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const a = join(dir, 'a.json');
  const b = join(dir, 'b.json');
  assert.throws(() => execFileSync(process.execPath, [SCRIPT, 'add', '--in', a, '--out', b],
    { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
});
