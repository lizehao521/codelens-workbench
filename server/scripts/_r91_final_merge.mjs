/**
 * R91-C1 最终收口 —— 把 helper 调用并进已有的 `Object.assign(row, patch)` 那一行，
 * 使每个文件净增 0 行（行数棘轮「只许缩不许涨」必须守住）。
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
  const lines = before.split('\n');
  const callIdx = lines.findIndex((l) => /^\s*applyCamelToSnake\(/.test(l));
  if (callIdx < 0) {
    report.push({ file: rel, action: 'no helper call line' });
    continue;
  }
  const indent = /^(\s*)/.exec(lines[callIdx])[1];
  const call = lines[callIdx].trim();
  lines.splice(callIdx, 1);
  // 把调用并进 Object.assign 那一行（其后紧跟的那一行）
  const assignIdx = lines.findIndex((l) => /Object\.assign\s*\(/.test(l));
  if (assignIdx < 0) {
    lines.splice(callIdx, 0, `${indent}${call}`);
    writeFileSync(file, lines.join('\n'), 'utf8');
    report.push({ file: rel, action: 'no assign line (restored)' });
    continue;
  }
  // 若 assign 行是 `if (row) Object.assign(row, patch);` → 改成两行合并：
  //   if (row) { Object.assign(row, patch); applyCamelToSnake(...); }
  lines[assignIdx] = lines[assignIdx].replace(
    /^(\s*)if \((\w+)\) Object\.assign\(\2, patch\);\s*$/,
    (m, ind, v) => `${ind}if (${v}) { Object.assign(${v}, patch); ${call.replace(/^\w+/, 'applyCamelToSnake')} }`,
  );
  if (!lines[assignIdx].includes('applyCamelToSnake')) {
    // 形式不同（如 const r = ...; if (r) Object.assign(r, patch);）→ 直接把调用接在 assign 行尾
    lines[assignIdx] = `${lines[assignIdx].replace(/;\s*$/, ';')} ${call}`;
  }
  writeFileSync(file, lines.join('\n'), 'utf8');
  report.push({ file: rel, action: 'call merged into assign line' });
}

for (const r of report) console.log(`${r.action.padEnd(30)} ${r.file}`);
