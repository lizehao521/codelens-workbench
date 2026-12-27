// 轮 86 递归文件搜索（exec 只许 node/git，无 grep/find 工具）
import { readdirSync, statSync, readFileSync } from 'node:fs';
import path from 'node:path';

const [root, needle, ...exts] = process.argv.slice(2);
const allow = exts.length ? exts : ['.ts', '.md', '.json', '.mjs'];
let hits = 0;
let files = 0;

function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') continue;
      walk(p);
      continue;
    }
    if (!allow.some((e) => p.endsWith(e))) continue;
    files += 1;
    let text;
    try {
      text = readFileSync(p, 'utf8');
    } catch {
      continue;
    }
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].includes(needle)) {
        hits += 1;
        console.log(`${p.replace(/\\/g, '/')}:${i + 1}: ${lines[i].slice(0, 200)}`);
      }
    }
  }
}

walk(root);
console.log(`-- hits: ${hits} / files scanned: ${files}`);
