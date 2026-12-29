import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTypeScript, buildFileContext, computeMetrics } from '../../scripts/review/lib/ast.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT_ARG = process.argv.find((a) => a.startsWith('--root='));
const ROOT = ROOT_ARG ? path.resolve(ROOT_ARG.slice('--root='.length)) : path.resolve(HERE, '../..');
const ts = loadTypeScript(ROOT);
const file = process.argv[2];
const code = fs.readFileSync(file, 'utf8');
const ctx = buildFileContext(file, file, code, ts);
const rows = [];
for (const fn of ctx.functions) {
  const m = computeMetrics(fn, ts);
  let name = fn.name && ts.isIdentifier(fn.name) ? fn.name.text : '<anon>';
  const p = fn.parent;
  if (name === '<anon>' && p && ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) name = p.name.text;
  if (m.lineCount >= 30 || m.cyclomatic >= 12) {
    rows.push(`${String(m.startLine).padStart(5)}-${String(m.endLine).padStart(5)} len=${String(m.lineCount).padStart(3)} cyc=${String(m.cyclomatic).padStart(2)} dep=${m.maxDepth} ${name}`);
  }
}
rows.sort((a, b) => Number(a.slice(0, 5)) - Number(b.slice(0, 5)));
console.log(rows.join('\n'));
console.log('total lines', code.split('\n').length);
