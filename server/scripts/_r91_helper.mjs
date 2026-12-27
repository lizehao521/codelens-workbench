/**
 * R91-C1 收尾脚本 —— 把 12 个桩里的 4 行映射换成一行 helper 调用（净 -3 行/文件），
 * 并补 import。目的：让「行数棘轮只许缩」不被打红（4 行映射会把 5 个文件顶过上限）。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve('tests');
const FILES = [
  'accounting-integrity.test.ts',
  'approval-dedup.test.ts',
  'executor-scope-marker.test.ts',
  'executor.service.test.ts',
  'mcp-first-use-approval.test.ts',
  'output-governance.test.ts',
  'review-facts-projection.test.ts',
  'self-upgrade/file-batch-atomicity.test.ts',
  'self-upgrade/fs-read-observation.test.ts',
  'sys-exec.test.ts',
  'tool-timeout-closure.test.ts',
  'tool-timeout-followup.test.ts',
];

/** 把 4 行映射块压成一行 helper 调用。 */
function compress(src) {
  return src.replace(
    /(?:[ \t]*if \((?:([A-Za-z_$][\w$]*) && )?patch\.(?:errorKind|errorMsg|resultRef|resultSummary) !== undefined\).*\n){1,4}/gm,
    (m) => {
      const varName = /\(([A-Za-z_$][\w$]*) as unknown as Record/.exec(m)?.[1] ?? null;
      if (!varName) return m;
      const indent = /^([ \t]*)/.exec(m)[1];
      return `${indent}applyCamelToSnake(${varName}, patch as unknown as Record<string, unknown>);\n`;
    },
  );
}

/** 在文件顶部（第一个 import 之后）插入 helper 的 import。 */
function addImport(src, rel) {
  if (/applyCamelToSnake/.test(src) && /import .*mark-finished-camel-snake/.test(src)) return src;
  const depth = rel.startsWith('self-upgrade/') ? '../../' : '../';
  const imp = `import { applyCamelToSnake } from '${depth}fixtures/mark-finished-camel-snake.js';\n`;
  const lines = src.split('\n');
  let lastImport = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (/^import\s/.test(lines[i])) lastImport = i;
    // 多行 import 的结束行（`} from '...';`）
    if (/^}\s*from\s/.test(lines[i])) lastImport = i;
  }
  if (lastImport < 0) return src;
  lines.splice(lastImport + 1, 0, imp.trimEnd());
  return lines.join('\n');
}

const report = [];
for (const rel of FILES) {
  const file = path.join(ROOT, rel);
  const before = readFileSync(file, 'utf8');
  let after = compress(before);
  after = addImport(after, rel);
  if (after !== before) {
    writeFileSync(file, after, 'utf8');
    const b = before.split('\n').length;
    const a = after.split('\n').length;
    report.push({ file: rel, action: `compressed ${b} -> ${a}` });
  } else {
    report.push({ file: rel, action: 'no change' });
  }
}

for (const r of report) console.log(`${r.action.padEnd(24)} ${r.file}`);
