import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnGateSync } from '../helpers/spawn-retry.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const scriptPath = path.join(repoRoot, 'scripts', 'check-code-shape.mjs');
const RULES = { maxLineLength: 180, maxStatementsPerLine: 1, maxFunctionLines: 60 };
// 单次子进程 timeout：正常 1–2s；分片负载下会被饿到超时返回 status=null（R135-C1）。
// 首跑 45s，未跑起来时由 spawnGateSync 按 2 倍 timeout 重试一次。
const T = 45_000;
// 用例上限：必须覆盖「首跑 + 重试」的最坏路径，避免 vitest 60s 全局超时误杀。
const TEST_T = 240_000;
const tempRoots: string[] = [];

afterEach(() => {
  while (tempRoots.length) {
    const dir = tempRoots.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

type Counts = { longLines: number; multiStatementLines: number; longFunctions: number };
const counts = (longLines: number, multiStatementLines = 0, longFunctions = 0): Counts =>
  ({ longLines, multiStatementLines, longFunctions });

function makeRoot(files: Record<string, string> = {}): string {
  const root = mkdtempSync(path.join(os.tmpdir(), 'code-shape-test-'));
  tempRoots.push(root);
  mkdirSync(path.join(root, 'server', 'src'), { recursive: true });
  mkdirSync(path.join(root, 'scripts'), { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content, 'utf8');
  }
  return root;
}

const baseFile = (root: string) => path.join(root, 'scripts', 'code-shape-baseline.json');
const auditFile = (root: string) => path.join(root, 'scripts', 'code-shape-audit.jsonl');

function writeBase(root: string, files: Record<string, Counts>): void {
  const sorted: Record<string, Counts> = {};
  for (const k of Object.keys(files).sort()) sorted[k] = files[k]!;
  writeFileSync(baseFile(root), `${JSON.stringify({ version: 1, rules: RULES, files: sorted }, null, 2)}\n`, 'utf8');
}

function readBase(root: string): { files: Record<string, Counts> } {
  return JSON.parse(readFileSync(baseFile(root), 'utf8'));
}

function runCli(root?: string, extra: string[] = [], cwd = repoRoot) {
  const args = root === undefined ? [...extra] : [`--root=${root}`, ...extra];
  const r = spawnGateSync(process.execPath, [scriptPath, ...args], { cwd, timeoutMs: T });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

const longLine = (name: string) => `const ${name} = "${'x'.repeat(180)}";`;

function longArrow(lines = 65): string {
  const body = Array.from({ length: lines - 2 }, (_, i) => `  // filler ${i}`).join('\n');
  return `export const longFn = () => {\n${body}\n};\n`;
}

describe('code-shape 代码形态组合棘轮', () => {
  it('干净文件 + 空基线 exit 0；未入基线违规 exit 1', () => {
    const clean = makeRoot({ 'server/src/ok.ts': 'export function ok() {\n  return 1;\n}\n' });
    writeBase(clean, {});
    const pass = runCli(clean);
    expect(pass.status, pass.stderr).toBe(0);
    expect(pass.stdout).toContain('[PASS] 代码形态棘轮通过');

    writeFileSync(path.join(clean, 'server/src/new.ts'), longLine('n') + '\n', 'utf8');
    const fail = runCli(clean);
    expect(fail.status).toBe(1);
    expect(fail.stderr).toContain('[FAIL] 代码形态棘轮未通过');
  }, TEST_T);

  it.each([
    ['longLines', longLine('onlyLong') + '\n'],
    ['multiStatementLines', 'const a = 1; const b = 2;\nexport { a, b };\n'],
    ['longFunctions', longArrow(65)],
  ])('三项规则独立触发：仅 %s 违规也在未入基线时报错', (metric, source) => {
    const root = makeRoot({ 'server/src/only.ts': source });
    writeBase(root, {});
    const r = runCli(root);
    expect(r.status, r.stderr).toBe(1);
    expect(r.stderr).toContain('unbaselined');
    expect(r.stderr).toContain(metric);
  }, TEST_T);

  it('AST 反误判：字符串分号、模板跨行、单行 if-return、跨行语句都不算一行多语句', () => {
    const cleanAst = [
      'export function small(x: boolean) {', '  const s = "a(); b();";', '  const t = `x;',
      'y;`;', '  if (x) return 1;', '  const z =', '    1;', '  return z + (s.length + t.length);', '}', '',
    ].join('\n');
    const root = makeRoot({ 'server/src/ast.ts': cleanAst });
    expect(runCli(root, ['--init']).status).toBe(0);
    expect(readBase(root).files).toEqual({});

    rmSync(baseFile(root));
    const arrow = longArrow(61).replace('longFn', 'arrowBig');
    writeFileSync(path.join(root, 'server/src/real.ts'),
      `const a = 1; const b = 2;\nexport { a, b };\n${arrow}${longArrow(62).replaceAll('longFn', 'longFn2')}`, 'utf8');
    expect(runCli(root, ['--init']).status).toBe(0);
    expect(readBase(root).files['server/src/real.ts']).toEqual(counts(0, 1, 2));
  }, TEST_T);

  it('CRLF 行尾先剥 \\r 再量长度；排除测试声明与隐藏目录文件', () => {
    const exact180 = `const s = "${'x'.repeat(167)}";`;
    const over181 = `const t = "${'x'.repeat(168)}";`;
    expect(exact180.length).toBe(180);
    const root = makeRoot({
      'server/src/ok.ts': `${exact180}\r\n`,
      'server/src/a.test.ts': `${longLine('testLine')}\n`,
      'server/src/a.d.ts': `${longLine('declLine')}\n`,
      'server/src/.hidden/h.ts': `${longLine('hiddenLine')}\n`,
      'client/src/node_modules/pkg/n.ts': `${longLine('nmLine')}\n`,
    });
    writeBase(root, {});
    expect(runCli(root).status).toBe(0);
    writeFileSync(path.join(root, 'server/src/ok.ts'), `${exact180}\r\n${over181}\r\nexport { s };\n`, 'utf8');
    const r = runCli(root);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('longLines');
  }, TEST_T);

  it('已入基线只减不增：等于/小于基线通过，超过基线或手工压低基线后超限 exit 1', () => {
    const rel = 'server/src/base.ts';
    const root = makeRoot({ [rel]: `${longLine('a')}\n${longLine('b')}\n` });
    writeBase(root, { [rel]: counts(2) });
    expect(runCli(root).status).toBe(0);
    writeFileSync(path.join(root, rel), `${longLine('a')}\n`, 'utf8');
    expect(runCli(root).status).toBe(0);
    writeBase(root, { [rel]: counts(1) });
    writeFileSync(path.join(root, rel), `${longLine('a')}\n${longLine('b')}\n`, 'utf8');
    const exceeded = runCli(root);
    expect(exceeded.status).toBe(1);
    expect(exceeded.stderr).toContain('exceeded');
    expect(exceeded.stderr).toContain('当前 2 > 基线 1');
  }, TEST_T);

  it('孤儿与三项归零条目不失败，并给出 --tighten / 毕业提示', () => {
    const rel = 'server/src/grad.ts';
    const root = makeRoot({ [rel]: 'export const ok = 1;\n' });
    writeBase(root, { [rel]: counts(2), 'server/src/gone.ts': counts(1) });
    const r = runCli(root);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('已不存在');
    expect(r.stdout).toContain('已可毕业移除');
  }, TEST_T);

  it('--init 仅收录非零违规文件、稳定排序，重复 --init exit 1 且逐字节不变', () => {
    const root = makeRoot({
      'server/src/z.ts': `${longLine('z')}\n`,
      'client/src/a.tsx': 'const a = 1; const b = 2;\nexport { a, b };\n',
      'server/src/clean.ts': 'export const c = 1;\n',
    });
    const first = runCli(root, ['--init']);
    expect(first.status, first.stderr).toBe(0);
    const raw = readFileSync(baseFile(root), 'utf8');
    expect(raw.endsWith('\n')).toBe(true);
    expect(Object.keys(readBase(root).files)).toEqual(['client/src/a.tsx', 'server/src/z.ts']);
    expect(runCli(root).status).toBe(0);
    const second = runCli(root, ['--init']);
    expect(second.status).toBe(1);
    expect(readFileSync(baseFile(root), 'utf8')).toBe(raw);
  }, TEST_T);

  it('--tighten 缺/空 --reason 或无基线均 exit 2 且不改盘', () => {
    const root = makeRoot({ 'server/src/a.ts': `${longLine('a')}\n` });
    const missing = runCli(root, ['--tighten', '--reason=x']);
    expect(missing.status).toBe(2);
    writeBase(root, { 'server/src/a.ts': counts(3) });
    const raw = readFileSync(baseFile(root), 'utf8');
    expect(runCli(root, ['--tighten']).status).toBe(2);
    expect(runCli(root, ['--tighten', '--reason=']).status).toBe(2);
    expect(readFileSync(baseFile(root), 'utf8')).toBe(raw);
    expect((() => { try { readFileSync(auditFile(root)); return false; } catch { return true; } })()).toBe(true);
  }, TEST_T);

  it('--tighten 只降不升、清孤儿与归零项、写 .bak 与 human 审计；noop 不写审计', () => {
    const root = makeRoot({
      'server/src/shrink.ts': `${longLine('a')}\n`,
      'server/src/rise.ts': `${longLine('a')}\n${longLine('b')}\n${longLine('c')}\n`,
      'server/src/grad.ts': 'export const ok = 1;\n',
      'server/src/newbad.ts': 'const a = 1; const b = 2;\nexport { a, b };\n',
    });
    writeBase(root, {
      'server/src/shrink.ts': counts(3, 2, 1), 'server/src/rise.ts': counts(1),
      'server/src/grad.ts': counts(2), 'server/src/gone.ts': counts(1),
    });
    const beforeRaw = readFileSync(baseFile(root), 'utf8');
    const r = runCli(root, ['--tighten', '--reason=收敛代码形态']);
    expect(r.status, r.stderr).toBe(0);
    expect(readFileSync(`${baseFile(root)}.bak`, 'utf8')).toBe(beforeRaw);
    const after = readBase(root).files;
    expect(after['server/src/rise.ts']!.longLines).toBe(1);
    expect(after['server/src/shrink.ts']).toEqual(counts(1, 0, 0));
    expect('server/src/grad.ts' in after).toBe(false);
    expect('server/src/gone.ts' in after).toBe(false);
    expect('server/src/newbad.ts' in after).toBe(false);
    const lines = readFileSync(auditFile(root), 'utf8').trim().split('\n');
    expect(lines).toHaveLength(1);
    const audit = JSON.parse(lines[0]!);
    expect(audit.attribution).toBe('human');
    expect(audit.reason).toBe('收敛代码形态');
    expect(audit.lowered.length).toBeGreaterThan(0);
    expect(audit.removed).toEqual(expect.arrayContaining(['server/src/gone.ts', 'server/src/grad.ts']));
    expect(audit.countsAfter).toBeLessThan(audit.countsBefore);

    const noop = runCli(root, ['--tighten', '--reason=再次确认']);
    expect(noop.status).toBe(0);
    expect(noop.stdout).toContain('无需下调');
    expect(readFileSync(auditFile(root), 'utf8').trim().split('\n')).toHaveLength(1);
  }, TEST_T);

  it('UNEXEC exit 2：根异常、0 扫描、缺/坏基线、语法错误、未知参数与互斥参数', () => {
    const root = makeRoot({ 'server/src/ok.ts': 'export const ok = 1;\n' });
    const badRoot = runCli(path.join(root, 'not-there'), ['--init']);
    expect(badRoot.status).toBe(2);
    expect(runCli(path.join(root, 'server', 'src', 'ok.ts'), ['--init']).status).toBe(2);

    const empty = makeRoot();
    writeBase(empty, {});
    expect(runCli(empty).status).toBe(2);
    const onlyExcluded = makeRoot({ 'server/src/a.test.ts': 'export const a = 1;\n' });
    writeBase(onlyExcluded, {});
    expect(runCli(onlyExcluded).status).toBe(2);

    expect(runCli(root).status).toBe(2);
    writeFileSync(baseFile(root), '{broken', 'utf8');
    expect(runCli(root).status).toBe(2);
    writeFileSync(baseFile(root), JSON.stringify({ version: 2, rules: RULES, files: {} }), 'utf8');
    expect(runCli(root).status).toBe(2);

    expect(runCli(root, ['--init', '--unknown']).status).toBe(2);
    expect(runCli(root, ['positional']).status).toBe(2);
    expect(runCli(root, ['--init', '--tighten', '--reason=x']).status).toBe(2);

    const syntax = makeRoot({ 'server/src/syntax.ts': 'export function broken( {\n' });
    writeBase(syntax, {});
    const sr = runCli(syntax);
    expect(sr.status).toBe(2);
    expect(sr.stderr).toContain('server/src/syntax.ts');
  }, TEST_T);

  it('相对 --root 按 cwd 解析，typescript 不依赖夹具 node_modules', () => {
    const parent = makeRoot();
    const rel = 'fixture-root';
    const relDir = path.join(parent, rel);
    mkdirSync(path.join(relDir, 'server/src'), { recursive: true });
    mkdirSync(path.join(relDir, 'scripts'), { recursive: true });
    writeFileSync(path.join(relDir, 'server/src/ok.ts'), 'export const ok = 1;\n', 'utf8');
    writeBase(relDir, {});
    const r = spawnGateSync(process.execPath, [scriptPath, `--root=${rel}`], { cwd: parent, timeoutMs: T });
    expect(r.status, r.stderr).toBe(0);
  }, TEST_T);

  it('--tighten 审计写失败时回滚基线（exit 2）、基线逐字节不变且无 .tmp 残留', () => {
    const rel = 'server/src/shrink.ts';
    const root = makeRoot({ [rel]: `${longLine('a')}\n` });
    writeBase(root, { [rel]: counts(3) });
    const beforeRaw = readFileSync(baseFile(root), 'utf8');
    mkdirSync(auditFile(root));
    const r = runCli(root, ['--tighten', '--reason=x']);
    expect(r.status).toBe(2);
    expect(readFileSync(baseFile(root), 'utf8')).toBe(beforeRaw);
    expect(readdirSync(path.join(root, 'scripts')).filter((n) => n.includes('.tmp'))).toEqual([]);
  }, TEST_T);

  it('基线 JSON 同层重复 key（files 键或条目 longLines）一律拒绝 exit 2', () => {
    const rel = 'server/src/a.ts';
    const root = makeRoot({ [rel]: `${longLine('a')}\n` });
    writeBase(root, { [rel]: counts(1) });
    expect(runCli(root).status).toBe(0);
    const wrap = (files: string) => `{"version":1,"rules":${JSON.stringify(RULES)},"files":${files}}`;
    const entry = '{"longLines":1,"multiStatementLines":0,"longFunctions":0}';
    const raws = [
      wrap(`{"${rel}":${entry},"${rel}":${entry}}`),
      wrap(`{"${rel}":{"longLines":1,"longLines":2,"multiStatementLines":0,"longFunctions":0}}`),
    ];
    for (const raw of raws) {
      writeFileSync(baseFile(root), raw, 'utf8');
      const r = runCli(root);
      expect(r.status, r.stderr).toBe(2);
      expect(r.stderr).toContain('duplicate key');
    }
  }, TEST_T);
});
