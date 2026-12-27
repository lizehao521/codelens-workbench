/**
 * R91-C1 修正脚本 —— 给映射块加存在性守卫（`row` 可能为 undefined）。
 *
 * 首版 `_r91_apply.mjs` 插的映射行直接解引用行变量，而桩的原有写法是
 * `if (row) Object.assign(row, patch)`（行不存在时跳过）—— 于是 `row === undefined` 时
 * 映射行会抛 `Cannot set properties of undefined`，把 `file-batch-atomicity.test.ts` 打红。
 * 本脚本把 `if (patch.X !== undefined) (V as ...)` 改成 `if (V && patch.X !== undefined) (V as ...)`。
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

const report = [];
for (const rel of FILES) {
  const file = path.join(ROOT, rel);
  const before = readFileSync(file, 'utf8');
  let after = before;
  // if (patch.errorKind !== undefined) (row as unknown ...) → if (row && patch.errorKind !== undefined) (row as ...)
  after = after.replace(
    /if \(patch\.(errorKind|errorMsg|resultRef|resultSummary) !== undefined\) \(([A-Za-z_$][\w$]*) as unknown as Record<string, unknown>\)\.(\w+) = patch\.\1;/g,
    (m, key, v, col) => `if (${v} && patch.${key} !== undefined) (${v} as unknown as Record<string, unknown>).${col} = patch.${key};`,
  );
  if (after !== before) {
    writeFileSync(file, after, 'utf8');
    report.push({ file: rel, action: 'guarded' });
  } else {
    report.push({ file: rel, action: 'no change' });
  }
}

for (const r of report) console.log(`${r.action.padEnd(12)} ${r.file}`);
