// R94 · 事实探针：在 server/src 全树里找 ToolErrorKind 的定义与全部取值引用
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const hits = [];

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p);
    else if (/\.(ts|tsx|mjs)$/.test(name)) {
      const src = readFileSync(p, 'utf8');
      if (src.includes('ToolErrorKind')) {
        hits.push({ file: relative(ROOT, p).replace(/\\/g, '/'), lines: src.split('\n').length });
      }
    }
  }
}

walk(join(ROOT, 'src'));
walk(join(ROOT, 'tests'));

console.log('ToolErrorKind 命中文件数 = ' + hits.length);
for (const h of hits) console.log(h.file + '  (lines=' + h.lines + ')');

// 打印定义处
for (const h of hits) {
  const src = readFileSync(join(ROOT, h.file), 'utf8');
  if (/ToolErrorKind\s*=\s*['"]/.test(src) || /type\s+ToolErrorKind\s*=/.test(src)) {
    const idx = src.search(/ToolErrorKind\s*=|type\s+ToolErrorKind\s*=/);
    console.log('=== DEF in ' + h.file + ' ===');
    console.log(src.slice(Math.max(0, idx - 400), idx + 1600));
  }
}
