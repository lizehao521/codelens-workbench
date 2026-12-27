/**
 * R91 基线 / 对照探针 —— 统计 `markFinished` 测试桩的「驼峰 patch → 下划线列」映射缺口。
 *
 * 判据口径：`ToolCallRepository.markFinished(id, fields)` 的入参是**驼峰**键名
 * （errorKind / errorMsg / resultRef / resultSummary / truncated），
 * 而 `ToolCallRow` 的列是**下划线**（error_kind / error_msg / result_ref / result_summary）。
 * 桩里若直接 `Object.assign(r, patch)`，断言 `row.error_kind` 永远读到 null —— 这是「假绿」源。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const TESTS = path.resolve('tests');

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (name.endsWith('.test.ts')) out.push(p);
  }
  return out;
}

/** 截取 markFinished 桩的函数体（从 `markFinished:` 起，到与之配对的右花括号）。 */
function stubBodies(src) {
  const bodies = [];
  const re = /markFinished\s*:\s*\(/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    // 找函数体的第一个 { （参数列表里没有花括号字面量）
    const braceStart = src.indexOf('{', src.indexOf(')', m.index));
    if (braceStart < 0) continue;
    let depth = 0;
    let end = -1;
    for (let i = braceStart; i < src.length; i += 1) {
      const c = src[i];
      if (c === '{') depth += 1;
      else if (c === '}') {
        depth -= 1;
        if (depth === 0) { end = i; break; }
      }
    }
    if (end > 0) bodies.push({ index: m.index, body: src.slice(braceStart, end + 1) });
  }
  return bodies;
}

const rows = [];
for (const file of walk(TESTS)) {
  const src = readFileSync(file, 'utf8');
  const bodies = stubBodies(src);
  if (bodies.length === 0) continue;
  const mapped = bodies.some((b) => /\.error_kind\s*=/.test(b.body));
  const assigns = bodies.some((b) => /Object\.assign\s*\(/.test(b.body));
  const noop = bodies.some((b) => /=>\s*undefined\s*[,;\n}]/.test(b.body));
  rows.push({
    file: path.relative(process.cwd(), file).split(path.sep).join('/'),
    stubs: bodies.length,
    mapped,
    assigns,
    noop,
    gap: assigns && !mapped,
  });
}

const gaps = rows.filter((r) => r.gap);
console.log('total test files with markFinished stub:', rows.length);
console.log('files with Object.assign stub but NO camel->snake mapping (GAP):', gaps.length);
for (const g of gaps) console.log('  GAP', g.file);
console.log('files with mapping already (OK):');
for (const r of rows.filter((x) => x.mapped)) console.log('  OK ', r.file);
console.log('files with no-op stub:');
for (const r of rows.filter((x) => x.noop && !x.assigns)) console.log('  NOOP', r.file);
