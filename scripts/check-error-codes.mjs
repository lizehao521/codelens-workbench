#!/usr/bin/env node
/**
 * 错误码注册表闸 · 只读检查（批次 1.1）。
 *
 * 为什么加：`server/src` 里曾散落 11 个未登记的 `new AppError('X', ..., status)` 字面量码，
 * 靠显式传 status 才没回落 500；`ErrorCode` / `STATUS_BY_CODE` 的编译期完备性检查对它们形同虚设。
 * 本闸把「字面量码 / ErrorCode.X 引用 ⊂ ErrorCode 注册表」变成可机检的常设读数。
 *
 * 断言：
 *   E1 注册表可解析 —— 从 `server/src/utils/errors.ts` 的 `export const ErrorCode = {...} as const` 抽 key
 *                    （不 import 编译后的 dist，避免依赖构建产物）
 *   E2 扫描范围非空 —— `server/src` 下非测试 `.ts` 至少 1 个文件、至少 1 处引用（0 引用 = 疑似解析失效）
 *   E3 码已登记 —— `new AppError('X')` / `new AppError("X")` / 纯模板 `new AppError(\`X\`)` 的字面量码，
 *                  以及 `ErrorCode.X` 引用，全部命中注册表
 * 健壮性：
 *   - 先做注释剥离（行注释 / 块注释 / 字符串 / 模板字面量），注释里的示例不误报
 *   - `new AppError(codeVar, ...)` / `` new AppError(`X_${y}`) `` 等动态码不按字面量报
 * 已知边界（互审 P1 记录）：只扫 `new AppError(...)` 与 `ErrorCode.X`；手写错误体
 *   `{ error: { code: 'X' } }`（checkpoints/sandbox-grants/judge 等 controller 里十余个码，
 *   如 CAPABILITY_DISABLED、CONFIRM_HEADER_REQUIRED、GRANT_NOT_FOUND）不在本闸范围，
 *   后续批次收口到 AppError / 中间件后再纳入。
 * 退出码：0 全 PASS；1 存在 FAIL（含注册表不可解析、扫描为空、发现未登记码）。
 * 用法：node scripts/check-error-codes.mjs [--root=<dir>]
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argRoot = process.argv.find((a) => a.startsWith('--root='));
const ROOT = argRoot ? path.resolve(argRoot.slice('--root='.length)) : path.resolve(HERE, '..');
const REGISTRY = path.join(ROOT, 'server', 'src', 'utils', 'errors.ts');
const SRC_DIR = path.join(ROOT, 'server', 'src');

const results = [];
const add = (check, status, msg, detail = '') => results.push({ check, status, msg, detail });

/** 剥离注释但保留换行与字符串字面量；用于避免注释示例与字符串内容干扰扫描。 */
function stripComments(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const next = src[i + 1];
    if (c === '/' && next === '/') {
      i += 2;
      while (i < n && src[i] !== '\n') { out += ' '; i += 1; }
    } else if (c === '/' && next === '*') {
      out += '  '; i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
        out += src[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      if (i < n) { out += '  '; i += 2; }
    } else if (c === "'" || c === '"' || c === '`') {
      const quote = c;
      out += c; i += 1;
      while (i < n) {
        const ch = src[i];
        if (ch === '\\') { out += ch + (src[i + 1] ?? ''); i += 2; continue; }
        if (quote === '`' && ch === '$' && src[i + 1] === '{') {
          out += '${'; i += 2;
          let depth = 1;
          while (i < n && depth > 0) {
            const d = src[i];
            if (d === '{') depth += 1;
            else if (d === '}') depth -= 1;
            out += d; i += 1;
          }
          continue;
        }
        out += ch;
        i += 1;
        if (ch === quote) break;
      }
    } else {
      out += c; i += 1;
    }
  }
  return out;
}

const lineAt = (text, idx) => text.slice(0, idx).split('\n').length;

/** 从 errors.ts 抽取 ErrorCode 对象的 key（不依赖 import / 构建产物）。 */
function parseRegistry(text) {
  const start = text.indexOf('export const ErrorCode');
  if (start < 0) return null;
  const end = text.indexOf('} as const', start);
  if (end < 0) return null;
  const block = text.slice(start, end);
  const keys = new Set();
  for (const m of block.matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]/gm)) {
    keys.add(m[1]);
  }
  return keys;
}

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === 'dist') continue;
      walk(abs, out);
    } else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) && !/\.d\.ts$/.test(e.name)) {
      out.push(abs);
    }
  }
  return out;
}

const rel = (abs) => path.relative(ROOT, abs).split(path.sep).join('/');

if (!existsSync(REGISTRY)) {
  add('E1', 'FAIL', `注册表文件不存在：${rel(REGISTRY)}`);
  report();
}
const registry = parseRegistry(readFileSync(REGISTRY, 'utf8'));
if (!registry || registry.size === 0) {
  add('E1', 'FAIL', `无法从 ${rel(REGISTRY)} 解析 ErrorCode 注册表`);
  report();
}
add('E1', 'PASS', `注册表可解析：${rel(REGISTRY)} 含 ${registry.size} 个 ErrorCode`);

const files = walk(SRC_DIR);
const refs = [];
const APP_RE = /new\s+AppError\s*\(\s*(?:'([A-Za-z_][A-Za-z0-9_]*)'|"([A-Za-z_][A-Za-z0-9_]*)"|`([A-Za-z_][A-Za-z0-9_]*)`)/g;
const EC_RE = /ErrorCode\.([A-Za-z_][A-Za-z0-9_]*)/g;
for (const abs of files) {
  const code = stripComments(readFileSync(abs, 'utf8'));
  let m;
  while ((m = APP_RE.exec(code))) {
    const hit = m[1] ?? m[2] ?? m[3];
    refs.push({ code: hit, kind: 'literal', at: `${rel(abs)}:${lineAt(code, m.index)}` });
  }
  while ((m = EC_RE.exec(code))) {
    refs.push({ code: m[1], kind: 'ErrorCode', at: `${rel(abs)}:${lineAt(code, m.index)}` });
  }
}

add(
  'E2',
  files.length > 0 && refs.length > 0 ? 'PASS' : 'FAIL',
  files.length > 0 && refs.length > 0
    ? `扫描范围：${rel(SRC_DIR)} 非测试 .ts 共 ${files.length} 个文件，命中 ${refs.length} 处错误码引用`
    : `扫描结果异常：${files.length} 个文件 / ${refs.length} 处引用（疑似扫描或解析失效）`,
);

const unregistered = refs.filter((r) => !registry.has(r.code));
const badCodes = [...new Set(unregistered.map((r) => r.code))].sort();
if (unregistered.length === 0) {
  add('E3', 'PASS', `全部字面量码 / ErrorCode 引用均已登记（${refs.length}/${refs.length} 处）`);
} else {
  add(
    'E3',
    'FAIL',
    `发现 ${badCodes.length} 个未登记错误码（${unregistered.length}/${refs.length} 处引用）：${badCodes.join(', ')}`,
    unregistered.slice(0, 20).map((r) => `${r.at} [${r.kind}] ${r.code}`).join('\n        '),
  );
}

report();

function report() {
  const fails = results.filter((r) => r.status === 'FAIL');
  for (const r of results) {
    console.log(`[${r.status}] ${r.check} ${r.msg}`);
    if (r.detail) console.log(`        ${r.detail}`);
  }
  console.log(`\n${fails.length === 0 ? 'PASS' : 'FAIL'}：${results.filter((r) => r.status !== 'FAIL').length}/${results.length} 项通过`);
  process.exit(fails.length === 0 ? 0 : 1);
}
