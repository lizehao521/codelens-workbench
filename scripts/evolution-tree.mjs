#!/usr/bin/env node
/* T-09 进化树 fit 留痕：纯函数 + 手写 CLI（ESM，无外部依赖）。默认 --out 相对 cwd，--root 指定 cwd。 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_OUT = 'docs/evolution/evolution-tree.json';
const SEED_EVIDENCE = 'seed / UNEXEC — 仅结构锚点，不代表验收';
const BASE_BRANCHES = new Set(['seed', 'frontier-grow', 'prune-recover']);
const GRAFT_RE = /^graft:([A-WY-Za-wy-z0-9_-]+)x([A-WY-Za-wy-z0-9_-]+)$/;

const isNonNegInt = (v) => Number.isInteger(v) && v >= 0;
const isNonEmptyStr = (v) => typeof v === 'string' && v.length > 0;
const isValidBranch = (b) => BASE_BRANCHES.has(b) || (typeof b === 'string' && GRAFT_RE.test(b));

/** fit = clamp(round(((passed - failed*2) / total) * 1000) / 10, 0, 100)；total=0 仅 seed 允许，非 seed 零改动不许留痕。 */
export function computeFit({ passed, failed, skipped = 0 } = {}) {
  const total = passed + failed + skipped;
  if (total === 0) return 0;
  return Math.max(0, Math.min(100, Math.round(((passed - failed * 2) / total) * 1000) / 10));
}

/** 返回错误字符串数组；空数组表示通过。 */
export function validateTree(tree) {
  if (!tree || typeof tree !== 'object' || Array.isArray(tree)) return ['tree must be an object'];
  const errs = [];
  if (tree.version !== 1) errs.push('version must be 1');
  const nodes = tree.nodes;
  if (!Array.isArray(nodes) || nodes.length === 0) errs.push('nodes must be a non-empty array');
  if (!isNonEmptyStr(tree.frontier)) errs.push('frontier must be a single string');
  if (!Array.isArray(nodes)) return errs;

  const byId = new Map();
  let seedCount = 0;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const at = `nodes[${i}]`;
    if (!n || typeof n !== 'object' || Array.isArray(n)) { errs.push(`${at} must be an object`); continue; }
    if (!isNonEmptyStr(n.id)) errs.push(`${at}.id must be a non-empty string`);
    else if (byId.has(n.id)) errs.push(`duplicate id: ${n.id}`);
    else byId.set(n.id, n);
    if (typeof n.label !== 'string') errs.push(`${at}.label must be a string`);
    if (n.branch === 'seed') seedCount++;
    if (!isValidBranch(n.branch)) errs.push(`${at}.branch invalid: ${String(n.branch)}`);
    if (n.branch === 'seed' && n.parent !== null) errs.push(`${at}: seed parent must be null`);
    if (n.parent === null && n.branch !== 'seed') errs.push(`${at}: non-seed parent must not be null`);
    for (const k of ['passed', 'failed']) if (!isNonNegInt(n[k])) errs.push(`${at}.${k} must be a non-negative integer`);
    const skipped = n.skipped === undefined ? 0 : n.skipped;
    if (!isNonNegInt(skipped)) errs.push(`${at}.skipped must be a non-negative integer`);
    const numsOk = isNonNegInt(n.passed) && isNonNegInt(n.failed) && isNonNegInt(skipped);
    if (numsOk && n.branch !== 'seed' && n.passed + n.failed + skipped === 0) errs.push(`${at}: non-seed node must have total changes > 0`);
    if (numsOk) {
      const expected = computeFit({ passed: n.passed, failed: n.failed, skipped });
      if (n.fit !== expected) errs.push(`${at}.fit must equal computeFit (${String(expected)})`);
    }
  }
  if (seedCount !== 1) errs.push(`expected exactly one seed, found ${seedCount}`);

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (!n || typeof n !== 'object' || n.parent === null) continue;
    if (!isNonEmptyStr(n.parent)) { errs.push(`nodes[${i}].parent must be a non-empty string or null`); continue; }
    if (n.parent === n.id) { errs.push(`self-parent: ${n.id}`); continue; }
    if (!byId.has(n.parent)) errs.push(`dangling parent: ${n.id} -> ${n.parent}`);
  }

  const state = new Map();
  const walk = (id, stack) => {
    const n = byId.get(id);
    if (!n || state.get(id) === 1) return;
    if (state.get(id) === 0) { errs.push(`cycle detected: ${[...stack, id].join(' -> ')}`); return; }
    state.set(id, 0);
    stack.push(id);
    if (typeof n.parent === 'string' && byId.has(n.parent)) walk(n.parent, stack);
    stack.pop();
    state.set(id, 1);
  };
  for (const id of byId.keys()) walk(id, []);
  if (isNonEmptyStr(tree.frontier) && !byId.has(tree.frontier)) errs.push(`frontier not in nodes: ${tree.frontier}`);
  return [...new Set(errs)];
}

/** 成功返回新树（不修改入参），失败抛 Error（与项目操作型输入守卫一致）；seed 只能由 init 生成。 */
export function addNode(tree, input) {
  const errs = validateTree(tree);
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    errs.push('input must be an object');
    throw new Error([...new Set(errs)].join('; '));
  }
  for (const k of ['id', 'label', 'branch', 'parent']) {
    if (!isNonEmptyStr(input[k])) errs.push(`input.${k} is required`);
  }
  for (const k of ['passed', 'failed']) if (!isNonNegInt(input[k])) errs.push(`input.${k} must be a non-negative integer`);
  const skipped = input.skipped === undefined ? 0 : input.skipped;
  if (!isNonNegInt(skipped)) errs.push('input.skipped must be a non-negative integer');
  if (input.branch === 'seed') errs.push('seed node can only be created by init');
  else if (!isValidBranch(input.branch)) errs.push(`input.branch invalid: ${String(input.branch)}`);
  if (input.branch !== 'seed' && isNonNegInt(input.passed) && isNonNegInt(input.failed) && isNonNegInt(skipped)
      && input.passed + input.failed + skipped === 0) errs.push('non-seed node must have total changes > 0');

  const byId = new Map();
  if (tree && Array.isArray(tree.nodes)) for (const n of tree.nodes) if (n && isNonEmptyStr(n.id)) byId.set(n.id, n);
  if (isNonEmptyStr(input.id) && byId.has(input.id)) errs.push(`duplicate id: ${input.id}`);
  if (isNonEmptyStr(input.parent) && !byId.has(input.parent)) errs.push(`dangling parent: ${input.parent}`);
  if (errs.length) throw new Error([...new Set(errs)].join('; '));

  const node = {
    id: input.id,
    label: input.label,
    fit: computeFit({ passed: input.passed, failed: input.failed, skipped }),
    branch: input.branch,
    parent: input.parent,
    passed: input.passed,
    failed: input.failed,
    skipped,
    createdAt: typeof input.createdAt === 'string' ? input.createdAt : '',
    evidence: typeof input.evidence === 'string' ? input.evidence : '',
  };
  return {
    version: 1,
    frontier: node.id,
    nodes: [...tree.nodes.map((n) => ({ ...n })), node],
  };
}

/** 输出 ASCII 树，frontier 节点追加 ` ← FRONTIER`。 */
export function renderTree(tree) {
  const errs = validateTree(tree);
  if (errs.length) throw new Error(`cannot render invalid tree: ${errs.join('; ')}`);
  const children = new Map();
  for (const n of tree.nodes) {
    if (!n || typeof n.parent !== 'string') continue;
    if (!children.has(n.parent)) children.set(n.parent, []);
    children.get(n.parent).push(n);
  }
  const root = tree.nodes.find((n) => n && n.branch === 'seed' && n.parent === null) ?? tree.nodes[0];
  const lines = [];
  const seen = new Set();
  const marker = (n) => (n.id === tree.frontier ? ' ← FRONTIER' : '');
  const visit = (node, prefix, isLast, isRoot) => {
    if (!node || seen.has(node.id)) return;
    seen.add(node.id);
    lines.push(isRoot
      ? `ROOT(${node.id},${node.fit})${marker(node)}`
      : `${prefix}${isLast ? '└─ ' : '├─ '}child(${node.id},${node.fit})${marker(node)}`);
    const kids = children.get(node.id) ?? [];
    const nextPrefix = isRoot ? '' : prefix + (isLast ? '   ' : '│  ');
    kids.forEach((kid, i) => visit(kid, nextPrefix, i === kids.length - 1, false));
  };
  visit(root, '', true, true);
  return lines.join('\n');
}

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    const key = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
    opts[key] = eq === -1 ? argv[++i] : arg.slice(eq + 1);
  }
  return opts;
}

function resolveTarget(opts, writeMode) {
  const base = opts.root ? resolve(opts.root) : process.cwd();
  if (opts.in !== undefined && opts.out !== undefined && opts.in !== opts.out) {
    throw new Error('--in and --out must not differ (avoid reading one tree and writing another)');
  }
  const target = writeMode ? (opts.out ?? DEFAULT_OUT) : (opts.in ?? opts.out ?? DEFAULT_OUT);
  return isAbsolute(target) ? target : resolve(base, target);
}

function readTree(file, display) {
  if (!existsSync(file)) throw new Error(`file not found: ${display}`);
  let tree;
  try {
    tree = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new Error(`invalid JSON: ${display}`);
  }
  return tree;
}

function writeTree(file, tree) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(tree, null, 2)}\n`, 'utf8');
}

function fail(errors) {
  const list = Array.isArray(errors) ? errors : [errors];
  for (const e of list) console.error(`[ERR] ${e}`);
  return 1;
}

function main(argv) {
  const [cmd, ...rest] = argv;
  const opts = parseArgs(rest);
  const display = opts.in ?? opts.out ?? DEFAULT_OUT;
  try {
    const file = resolveTarget(opts, cmd === 'init' || cmd === 'add');
    if (cmd === 'init') {
      const tree = {
        version: 1,
        frontier: 'root',
        nodes: [{
          id: 'root', label: '基线种子', fit: 0, branch: 'seed', parent: null,
          passed: 0, failed: 0, skipped: 0, createdAt: new Date().toISOString(),
          evidence: SEED_EVIDENCE,
        }],
      };
      const errs = validateTree(tree);
      if (errs.length) return fail(errs);
      writeTree(file, tree);
      console.log(`PASS: init seed root -> ${display}`);
      return 0;
    }
    if (cmd === 'add') {
      const tree = readTree(file, display);
      const num = (k, required) => {
        if (opts[k] === undefined) return required ? NaN : 0;
        return /^\d+$/.test(opts[k]) ? Number(opts[k]) : NaN;
      };
      const input = {
        id: opts.id, label: opts.label, branch: opts.branch, parent: opts.parent,
        passed: num('passed', true), failed: num('failed', true),
        ...(opts.skipped !== undefined ? { skipped: num('skipped', false) } : {}),
        ...(opts.evidence !== undefined ? { evidence: opts.evidence } : {}),
        createdAt: new Date().toISOString(),
      };
      const result = addNode(tree, input);
      const errs = validateTree(result);
      if (errs.length) return fail(errs);
      writeTree(file, result);
      console.log(`PASS: added ${result.frontier}, fit=${result.nodes.at(-1).fit}`);
      return 0;
    }
    if (cmd === 'check') {
      const tree = readTree(file, display);
      const errs = validateTree(tree);
      if (errs.length) return fail(errs);
      console.log(`PASS: ${tree.nodes.length} nodes, frontier=${tree.frontier}`);
      return 0;
    }
    if (cmd === 'render') {
      console.log(renderTree(readTree(file, display)));
      return 0;
    }
    return fail([`unknown command: ${cmd ?? '(none)'}`, 'usage: init | add | check | render']);
  } catch (e) {
    return fail([e.message]);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  process.exit(main(process.argv.slice(2)));
}
