import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTypeScript, buildFileContext, computeMetrics } from '../../scripts/review/lib/ast.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT_ARG = process.argv.find((a) => a.startsWith('--root='));
const ROOT = ROOT_ARG ? path.resolve(ROOT_ARG.slice('--root='.length)) : path.resolve(HERE, '../..');
const ts = loadTypeScript(ROOT);
const probe = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/review/round61-gate-probe.json'), 'utf8'));
const skip = [
  'services/eval/suites.ts',
  'services/judge/',
  'services/rsi/generation-evidence.test.ts',
  'services/rsi/rsi-bridge.service.ts',
  'desktop/main.cjs',
];
const norm = (s) => String(s || '').replace(/\\/g, '/');
const x2l = (probe.findings || []).filter((x) => x.rule === 'X2L-cross-hotspot' && !skip.some((s) => norm(x.file).includes(s)));

const outDir = 'docs/review/_r62_slices';
fs.mkdirSync(outDir, { recursive: true });
const index = [];
let n = 0;
for (const h of x2l) {
  const file = norm(h.file);
  const code = fs.readFileSync(file, 'utf8');
  const ctx = buildFileContext(file, file, code, ts);
  const metricsCache = new Map();
  ctx.getMetrics = (fn) => {
    if (!metricsCache.has(fn)) metricsCache.set(fn, computeMetrics(fn, ts));
    return metricsCache.get(fn);
  };
  const lines = code.split('\n');
  // find all findings in that file from probe to know the exact ranges of B/A items
  const fileFindings = (probe.findings || []).filter((f) => norm(f.file) === file);
  // find function containing h.line
  let target = null;
  for (const fn of ctx.functions) {
    const m = ctx.getMetrics(fn);
    if (h.line >= m.startLine && h.line <= m.endLine) {
      if (!target || m.lineCount < target.lineCount) {
        const p = fn.parent;
        let name = fn.name && ts.isIdentifier(fn.name) ? fn.name.text : '<anon>';
        if (name === '<anon>' && p && ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) name = p.name.text;
        target = { startLine: m.startLine, endLine: m.endLine, name, lineCount: m.lineCount };
      }
    }
  }
  if (!target) {
    index.push(`${file}:${h.line} NO-FN-FOUND`);
    continue;
  }
  n++;
  const a = Math.max(1, target.startLine - 2);
  const b = Math.min(lines.length, target.endLine + 2);
  const slice = lines.slice(a - 1, b).map((l, i) => `${String(a + i).padStart(4)}| ${l}`).join('\n');
  const fnFindings = fileFindings
    .filter((f) => f.line >= target.startLine && f.line <= target.endLine && f.rule !== 'X2L-cross-hotspot')
    .map((f) => `${f.rule}@${f.line} ${String(f.evidence || '').slice(0, 120)}`)
    .join('\n  ');
  const fileName = `${outDir}/${String(n).padStart(2, '0')}_${file.replace(/[/.]/g, '_')}.txt`;
  fs.writeFileSync(
    fileName,
    `# ${file}:${h.line} ${h.symbol} fn[${target.startLine}-${target.endLine}] lines=${target.lineCount}\n# evidence: ${h.evidence}\n## findings in fn:\n  ${fnFindings}\n\n${slice}\n`
  );
  index.push(`${String(n).padStart(2)} ${file}:${h.line} ${target.name} [${target.startLine}-${target.endLine}] -> ${fileName}`);
}
fs.writeFileSync(`${outDir}/_index.txt`, index.join('\n') + '\n');
console.log(index.join('\n'));
