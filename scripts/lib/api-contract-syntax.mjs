/**
 * 接口契约扫描 · 轻量词法工具（批次 1.4）。
 * 不引第三方依赖：手写跳过字符串/模板/注释即可满足「找 router.xxx() 与 helper() 调用」的精度。
 * 已知边界：正则字面量里的引号/`//` 不识别（当前相关源码不含此类写法）。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

export const readText = (p) => readFileSync(p, 'utf8');
export const relPosix = (root, p) => path.relative(root, p).split(path.sep).join('/');

/** 跳过从 i 开始的字符串/模板字面量（i 指向引号），返回字面量结束后的下标。 */
export function skipString(src, i) {
  const q = src[i];
  if (q === "'" || q === '"') {
    i += 1;
    while (i < src.length) {
      if (src[i] === '\\') { i += 2; continue; }
      if (src[i] === q) return i + 1;
      i += 1;
    }
    return i;
  }
  i += 1;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') { i += 2; continue; }
    if (c === '`') return i + 1;
    if (c === '$' && src[i + 1] === '{') { i = skipBalanced(src, i + 1, '{', '}'); continue; }
    i += 1;
  }
  return i;
}

/** 跳过从 i 开始的配对括号（i 指向 open），返回配对括号之后的下标。 */
export function skipBalanced(src, i, open, close) {
  let depth = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "'" || c === '"' || c === '`') { i = skipString(src, i); continue; }
    if (c === open) { depth += 1; i += 1; continue; }
    if (c === close) { depth -= 1; i += 1; if (depth === 0) return i; continue; }
    i += 1;
  }
  return i;
}

/** 剥注释但保留字符串/模板内容与换行（行号不变）。 */
export function stripComments(src) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "'" || c === '"' || c === '`') {
      const j = skipString(src, i);
      out += src.slice(i, j);
      i = j;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i += 1;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') out += '\n';
        i += 1;
      }
      i += 2;
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

/** 记录所有字符串/模板字面量区间，用于排除「字面量内部的伪调用」。 */
export function stringRanges(src) {
  const ranges = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "'" || c === '"' || c === '`') {
      const j = skipString(src, i);
      ranges.push([i, j]);
      i = j;
      continue;
    }
    i += 1;
  }
  return ranges;
}
export const inRanges = (ranges, idx) => ranges.some(([a, b]) => idx >= a && idx < b);

/** 提取 openIdx 处 '(' 的实参列表（顶层逗号切分，括号/字面量内不切）。 */
export function extractArgs(src, openIdx) {
  if (src[openIdx] !== '(') return null;
  const args = [];
  let depth = 0;
  let start = openIdx + 1;
  let i = openIdx;
  while (i < src.length) {
    const c = src[i];
    if (c === "'" || c === '"' || c === '`') { i = skipString(src, i); continue; }
    if (c === '(' || c === '[' || c === '{') { depth += 1; i += 1; continue; }
    if (c === ')' || c === ']' || c === '}') {
      depth -= 1;
      if (depth === 0) { args.push(src.slice(start, i)); return args; }
      i += 1;
      continue;
    }
    if (c === ',' && depth === 1) { args.push(src.slice(start, i)); start = i + 1; }
    i += 1;
  }
  return null;
}

/** 纯字面量（单/双引号或无插值模板）→ 字符串；否则 null。 */
export function unquote(arg) {
  const a = String(arg ?? '').trim();
  const q = a[0];
  if (q !== "'" && q !== '"' && q !== '`') return null;
  const end = skipString(a, 0);
  if (a.slice(end).trim() !== '') return null;
  const inner = a.slice(1, end - 1);
  return q === '`' && inner.includes('${') ? null : inner;
}

/** 模板里的 ${...} → :param（括号配对，允许嵌套表达式）。 */
function replaceExprs(s) {
  let out = '';
  let i = 0;
  while (i < s.length) {
    if (s[i] === '$' && s[i + 1] === '{') { i = skipBalanced(s, i + 1, '{', '}'); out += ':param'; continue; }
    out += s[i];
    i += 1;
  }
  return out;
}

/**
 * 路径归一：`:xxx` / `${expr}` 段 → `:param`；剥查询串；折叠空段与尾斜杠。
 * 例：`/sessions/${encodeURIComponent(id)}/summary?x=1` → `/sessions/:param/summary`
 */
export function normalizePath(raw, { isTemplate = false } = {}) {
  let s = isTemplate ? replaceExprs(String(raw)) : String(raw);
  const q = s.indexOf('?');
  if (q >= 0) s = s.slice(0, q);
  const segs = s
    .split('/')
    .map((seg) => (seg.startsWith(':') || seg.includes(':param') || seg.includes('${') ? ':param' : seg))
    .filter(Boolean);
  return `/${segs.join('/')}`;
}

/** 拼接挂载前缀与子路径。 */
export function joinPath(prefix, sub) {
  const segs = `${prefix || ''}/${sub || ''}`.split('/').filter(Boolean);
  return `/${segs.join('/')}`;
}

export function lineAt(src, idx) {
  let line = 1;
  for (let i = 0; i < idx && i < src.length; i += 1) if (src[i] === '\n') line += 1;
  return line;
}

/**
 * R149-B4：client/src/types/index.ts 已改为纯聚合入口（export * 重导出），AgentSSEEventType 声明落在同目录切片
 * （client/src/types/sse.ts 等）。先查 index.ts，再按文件名序扫同目录 *.ts；返回字面量事件名数组，找不到返回 []。
 */
export function readSseClientType(root) {
  const dir = path.join(root, 'client', 'src', 'types');
  const files = [path.join(dir, 'index.ts'), ...(existsSync(dir) ? readdirSync(dir).sort().map((n) => path.join(dir, n)) : [])];
  for (const f of files) {
    if (!f.endsWith('.ts') || !existsSync(f)) continue;
    const src = stripComments(readFileSync(f, 'utf8'));
    const at = /\bexport\s+type\s+AgentSSEEventType\s*=/.exec(src);
    if (!at) continue;
    const rest = src.slice(at.index + at[0].length), semi = rest.indexOf(';');
    const body = semi >= 0 ? rest.slice(0, semi) : rest;
    return (body.match(/['"][^'"]+['"]/g) ?? []).map((s) => s.slice(1, -1));
  }
  return [];
}
