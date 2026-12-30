#!/usr/bin/env node
/**
 * 代码形态组合棘轮门：longLines（>180 字符行数）、multiStatementLines（一行多语句行数）、
 * longFunctions（>60 行函数个数）只减不增。不在基线的文件必须三项全 0。
 *
 * 用法：node scripts/check-code-shape.mjs [--root=<dir>]
 *       node scripts/check-code-shape.mjs --init
 *       node scripts/check-code-shape.mjs --tighten --reason=<text>
 *       node scripts/check-code-shape.mjs --self-test
 * 退出码：0 通过 / 1 违规（或 --init 拒绝覆盖）/ 2 UNEXEC（参数、根、基线、扫描或解析错误）。
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rootFromHere } from './lib/gate-root.mjs';
import { METRICS, RULES, buildBaseline, commitTighten, evaluate, readBaseline, scanRepository, tightenBaseline, writeTextAtomic } from './lib/code-shape-scan.mjs';

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const HERE_ROOT = rootFromHere(import.meta.url, 1);

function parseArgs(argv) {
  const opts = { init: false, tighten: false, selfTest: false, root: undefined, reason: undefined };
  for (const arg of argv) {
    if (arg === '--init') opts.init = true;
    else if (arg === '--tighten') opts.tighten = true;
    else if (arg === '--self-test') opts.selfTest = true;
    else if (arg.startsWith('--root=')) opts.root = arg.slice('--root='.length);
    else if (arg.startsWith('--reason=')) opts.reason = arg.slice('--reason='.length);
    else throw new Error(`未知参数：${arg}`);
  }
  if (opts.init && opts.tighten) throw new Error('--init 与 --tighten 不可同时指定');
  if (opts.selfTest && (opts.init || opts.tighten)) throw new Error('自证模式不可与 --init/--tighten 混用');
  if (opts.root !== undefined && opts.root.length === 0) throw new Error('--root= 不可为空');
  return opts;
}

function resolveRoot(opts) {
  const root = opts.root === undefined ? HERE_ROOT : path.resolve(process.cwd(), opts.root);
  try {
    if (!statSync(root).isDirectory()) throw new Error('不是目录');
  } catch (err) {
    throw new Error(`--root 目录不存在或不可访问：${root}（${err instanceof Error ? err.message : String(err)}）`);
  }
  return root;
}

export function serializeBaseline(value) {
  const rows = Object.keys(value.files).sort().map((key, index, all) => {
    const v = value.files[key];
    const comma = index < all.length - 1 ? ',' : '';
    return `    ${JSON.stringify(key)}: { "longLines": ${v.longLines}, "multiStatementLines": ${v.multiStatementLines}, "longFunctions": ${v.longFunctions} }${comma}`;
  });
  const { maxLineLength, maxStatementsPerLine, maxFunctionLines } = value.rules;
  return ['{', `  "version": ${value.version},`,
    `  "rules": { "maxLineLength": ${maxLineLength}, "maxStatementsPerLine": ${maxStatementsPerLine}, "maxFunctionLines": ${maxFunctionLines} },`,
    '  "files": {', ...rows, '  }', '}', ''].join('\n');
}

function writeJsonAtomic(file, value) {
  writeTextAtomic(file, serializeBaseline(value));
}

function baselinePaths(root) {
  const file = path.join(root, 'scripts', 'code-shape-baseline.json');
  return { file, audit: path.join(root, 'scripts', 'code-shape-audit.jsonl') };
}

function cmdInit(root, requireAll = false) {
  const { file } = baselinePaths(root);
  if (existsSync(file)) {
    console.error(`[FAIL] 基线已存在，拒绝覆盖（防刷高基线）：${file}`);
    return 1;
  }
  const scan = scanRepository(root, requireAll);
  const baseline = buildBaseline(scan.files);
  mkdirSync(path.dirname(file), { recursive: true });
  writeJsonAtomic(file, baseline);
  console.log(`[PASS] 代码形态基线已初始化：${Object.keys(baseline.files).length} 个违规条目（扫描 ${scan.fileCount} 个文件）`);
  return 0;
}

function cmdTighten(root, reason, requireAll = false) {
  if (reason === undefined || reason.trim().length === 0) throw new Error('--tighten 必须提供非空 --reason=<text>');
  const { file, audit } = baselinePaths(root);
  if (!existsSync(file)) throw new Error(`基线不存在，拒绝 tighten：${file}`);
  const beforeRaw = readFileSync(file, 'utf8');
  const baseline = readBaseline(file);
  const scan = scanRepository(root, requireAll);
  const result = tightenBaseline(baseline, scan.files);
  if (!result.changed) {
    console.log(`[PASS] 代码形态基线无需下调（基线 ${Object.keys(baseline.files).length} 条，未写盘）`);
    return 0;
  }
  const entry = { ts: new Date().toISOString(), attribution: 'human', reason,
    lowered: result.lowered, removed: result.removed, countsBefore: result.countsBefore, countsAfter: result.countsAfter };
  commitTighten(file, audit, serializeBaseline(result.baseline), entry, beforeRaw);
  console.log(`[PASS] 代码形态基线已收紧：下调 ${result.lowered.length} 项，移除 ${result.removed.length} 条，合计 ${result.countsBefore} -> ${result.countsAfter}（已备份 .bak 并写审计）`);
  return 0;
}

function printHints(report) {
  if (report.orphans.length) console.log(`提示：${report.orphans.length} 个基线条目对应文件已不存在，可用 --tighten 清理：${report.orphans.join(', ')}`);
  if (report.graduated.length) console.log(`提示：以下条目当前三项已全 0，已可毕业移除（--tighten）：${report.graduated.join(', ')}`);
}

function cmdCheck(root, requireAll = false) {
  const { file } = baselinePaths(root);
  const baseline = readBaseline(file);
  const scan = scanRepository(root, requireAll);
  const report = evaluate(scan.files, baseline.files);
  printHints(report);
  if (report.violations.length > 0) {
    for (const v of report.violations) console.error(`[FAIL] (${v.type}) ${v.message}`);
    console.error(`[FAIL] 代码形态棘轮未通过（扫描 ${scan.fileCount} 文件，违规 ${report.violations.length} 项）`);
    return 1;
  }
  console.log(`扫描文件 ${scan.fileCount} 个，基线条目 ${Object.keys(baseline.files).length} 个，违规 0`);
  console.log('[PASS] 代码形态棘轮通过');
  return 0;
}

function runSelfChild(args, cwd = HERE_ROOT) {
  return spawnSync(process.execPath, [SCRIPT_PATH, ...args], { cwd, encoding: 'utf8', timeout: 30_000 });
}

function expectCode(result, code, label) {
  if (result.status !== code) {
    throw new Error(`${label}：期望 exit ${code}，实得 ${result.status}\nstdout: ${result.stdout}\nstderr: ${result.stderr}`);
  }
}

function assertOk(cond, msg) {
  if (!cond) throw new Error(msg);
}

function makeFixture(base, name, sources = {}) {
  const dir = path.join(base, name);
  mkdirSync(path.join(dir, 'server', 'src'), { recursive: true });
  mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  for (const [rel, content] of Object.entries(sources)) {
    const full = path.join(dir, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content, 'utf8');
  }
  return dir;
}

function putBaseline(dir, files) {
  const sorted = {};
  for (const k of Object.keys(files).sort()) sorted[k] = files[k];
  writeJsonAtomic(baselinePaths(dir).file, { version: 1, rules: { ...RULES }, files: sorted });
}

const zero = () => ({ longLines: 0, multiStatementLines: 0, longFunctions: 0 });
const counts = (longLines, multiStatementLines = 0, longFunctions = 0) => ({ longLines, multiStatementLines, longFunctions });
const longLine = (name) => `const ${name} = "${'x'.repeat(180)}";`;

function longArrow(name = 'longFn', lines = 65) {
  const body = Array.from({ length: lines - 2 }, (_, i) => `  // filler ${i}`).join('\n');
  return `export const ${name} = () => {\n${body}\n};\n`;
}

function longMethod() {
  const body = Array.from({ length: 60 }, (_, i) => `  // filler ${i}`).join('\n');
  return `export class K {\n  m() {\n${body}\n  }\n}\n`;
}

function selfTestBasics(base) {
  const clean = makeFixture(base, 'clean', { 'server/src/ok.ts': 'export function ok() {\n  return 1;\n}\n' });
  putBaseline(clean, {});
  const cleanRun = runSelfChild([`--root=${clean}`]);
  expectCode(cleanRun, 0, '干净文件');
  assertOk(cleanRun.stdout.includes('[PASS] 代码形态棘轮通过'), '干净文件缺 PASS 行');

  const bads = makeFixture(base, 'bads', {
    'server/src/l.ts': `${longLine('a')}\n`,
    'server/src/m.ts': 'const a = 1; const b = 2;\nexport { a, b };\n',
    'server/src/f.ts': longArrow(),
  });
  putBaseline(bads, {});
  expectCode(runSelfChild([`--root=${bads}`]), 1, '未入基线三类违规');

  const bf = 'server/src/base.ts';
  const baseDir = makeFixture(base, 'based', { [bf]: `${longLine('a')}\n${longLine('b')}\n` });
  putBaseline(baseDir, { [bf]: counts(2) });
  expectCode(runSelfChild([`--root=${baseDir}`]), 0, '基线 2 实际 2');
  writeFileSync(path.join(baseDir, bf), `${longLine('a')}\n`, 'utf8');
  expectCode(runSelfChild([`--root=${baseDir}`]), 0, '基线 2 实际 1');
  writeFileSync(path.join(baseDir, bf), `${longLine('a')}\n${longLine('b')}\n${longLine('c')}\n`, 'utf8');
  expectCode(runSelfChild([`--root=${baseDir}`]), 1, '基线 2 实际 3');

  const astDir = makeFixture(base, 'ast', { 'server/src/ast.ts': [
    'export function small(x: boolean) {', '  const s = "a(); b();";', '  const t = `x;', 'y;', '`;',
    '  if (x) return 1;', '  const z =', '    1;', '  return z + (s.length ? t.length : 0);', '}',
    longArrow('arrowBig'), longMethod(),
  ].join('\n') });
  const metrics = scanRepository(astDir).files['server/src/ast.ts'];
  assertOk(metrics.multiStatementLines === 0, `AST 反误判 multiStatementLines 应为 0：${JSON.stringify(metrics)}`);
  assertOk(metrics.longFunctions === 2, `箭头与方法各计 1 个 longFunctions：${JSON.stringify(metrics)}`);
}

function selfTestInitTighten(base) {
  const initDir = makeFixture(base, 'init', { 'server/src/clean.ts': 'export const ok = 1;\n', 'server/src/bad.ts': 'const a = 1; const b = 2;\nexport { a, b };\n' });
  expectCode(runSelfChild([`--root=${initDir}`, '--init']), 0, '首次 --init');
  const initRaw = readFileSync(baselinePaths(initDir).file, 'utf8');
  const initJson = JSON.parse(initRaw);
  assertOk(Object.keys(initJson.files).join(',') === 'server/src/bad.ts', '--init 只应收违规文件');
  expectCode(runSelfChild([`--root=${initDir}`, '--init']), 1, '重复 --init 拒绝');
  assertOk(readFileSync(baselinePaths(initDir).file, 'utf8') === initRaw, '重复 --init 不得改文件');

  const tDir = makeFixture(base, 'tighten', {
    'server/src/shrink.ts': longLine('a') + '\n',
    'server/src/rise.ts': `${longLine('a')}\n${longLine('b')}\n${longLine('c')}\n`,
    'server/src/graduate.ts': 'export const ok = 1;\n',
    'server/src/newbad.ts': 'const a = 1; const b = 2;\nexport { a, b };\n',
  });
  putBaseline(tDir, {
    'server/src/shrink.ts': counts(3, 2, 1), 'server/src/rise.ts': counts(1),
    'server/src/graduate.ts': counts(2), 'server/src/gone.ts': counts(1),
  });
  const tFile = baselinePaths(tDir).file;
  const before = readFileSync(tFile, 'utf8');
  expectCode(runSelfChild([`--root=${tDir}`, '--tighten']), 2, 'tighten 缺 reason');
  assertOk(readFileSync(tFile, 'utf8') === before, '缺 reason 不得改基线');
  expectCode(runSelfChild([`--root=${tDir}`, '--tighten', '--reason=人工收紧']), 0, 'tighten 执行');
  const after = JSON.parse(readFileSync(tFile, 'utf8'));
  assertOk(after.files['server/src/rise.ts'].longLines === 1, 'tighten 不得抬升计数');
  assertOk(after.files['server/src/shrink.ts'].longLines === 1 && after.files['server/src/shrink.ts'].multiStatementLines === 0, 'tighten 下调项错误');
  assertOk(!('server/src/graduate.ts' in after.files) && !('server/src/gone.ts' in after.files), '毕业/孤儿未移除');
  assertOk(!('server/src/newbad.ts' in after.files), 'tighten 不得新增未入基线条目');
  const auditRaw = readFileSync(baselinePaths(tDir).audit, 'utf8').trim().split('\n').pop();
  const audit = JSON.parse(auditRaw);
  assertOk(audit.attribution === 'human' && audit.reason === '人工收紧' && Array.isArray(audit.lowered) && Array.isArray(audit.removed), '审计字段不符');
  assertOk(typeof audit.countsBefore === 'number' && typeof audit.countsAfter === 'number', '审计合计字段缺失');
  const rbDir = makeFixture(base, 'rb', { 'server/src/s.ts': longLine('a') + '\n' });
  putBaseline(rbDir, { 'server/src/s.ts': counts(3) });
  const rbRaw = readFileSync(baselinePaths(rbDir).file, 'utf8');
  mkdirSync(baselinePaths(rbDir).audit);
  expectCode(runSelfChild([`--root=${rbDir}`, '--tighten', '--reason=x']), 2, '审计写失败回滚基线');
  assertOk(readFileSync(baselinePaths(rbDir).file, 'utf8') === rbRaw, '审计失败回滚后基线不逐字节相等');
}

function selfTestErrors(base) {
  const missing = path.join(base, 'does-not-exist');
  expectCode(runSelfChild([`--root=${missing}`]), 2, '不存在 --root');
  const empty = makeFixture(base, 'empty');
  putBaseline(empty, {});
  expectCode(runSelfChild([`--root=${empty}`]), 2, '0 目标文件');
  const noBase = makeFixture(base, 'no-base', { 'server/src/a.ts': 'export const a = 1;\n' });
  expectCode(runSelfChild([`--root=${noBase}`]), 2, '缺基线');
  putBaseline(noBase, { 'server/src/a.ts': counts(1) });
  writeFileSync(baselinePaths(noBase).file, readFileSync(baselinePaths(noBase).file, 'utf8').replace('"longLines": 1', '"longLines": 1, "longLines": 2'), 'utf8');
  expectCode(runSelfChild([`--root=${noBase}`]), 2, '基线重复 key');
  expectCode(runSelfChild([`--root=${noBase}`, '--init', '--bogus']), 2, '未知参数');
}

function runSelfTest() {
  const base = mkdtempSync(path.join(os.tmpdir(), 'code-shape-selftest-'));
  try {
    selfTestBasics(base);
    selfTestInitTighten(base);
    selfTestErrors(base);
    console.log('[PASS] 代码形态棘轮自证');
    return 0;
  } catch (err) {
    console.error(`[FAIL] 代码形态棘轮自证失败：${err instanceof Error ? err.message : String(err)}`);
    return 1;
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

function main() {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.selfTest) return runSelfTest();
    const root = resolveRoot(opts);
    if (opts.init) return cmdInit(root, opts.root === undefined);
    if (opts.tighten) return cmdTighten(root, opts.reason, opts.root === undefined);
    return cmdCheck(root, opts.root === undefined);
  } catch (err) {
    console.error(`[UNEXEC] 代码形态棘轮无法执行：${err instanceof Error ? err.message : String(err)}`);
    return 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === SCRIPT_PATH) {
  process.exitCode = main();
}
