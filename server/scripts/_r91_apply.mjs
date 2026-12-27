/**
 * R91-C1 执行脚本 —— 给 12 个测试桩补「驼峰 patch → 下划线列」映射。
 *
 * 只动 `markFinished` 桩的函数体：在 `Object.assign(r, patch)` 之后追加 4 行映射
 * （errorKind / errorMsg / resultSummary / truncated）。不改断言、不改生产代码。
 * 幂等：已含 `.error_kind =` 的文件跳过。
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

/** 找到 markFinished 桩的函数体区间（括号配对），返回 {start,end,body}。 */
function stubRange(src) {
  const re = /markFinished\s*:\s*\(/g;
  const m = re.exec(src);
  if (!m) return null;
  const braceStart = src.indexOf('{', src.indexOf(')', m.index));
  if (braceStart < 0) return null;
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
  if (end < 0) return null;
  return { start: braceStart, end, body: src.slice(braceStart, end + 1) };
}

/** 从桩体里取出「行变量名」（Object.assign 的第一个实参）。 */
function rowVar(body) {
  const m = /Object\.assign\s*\(\s*([A-Za-z_$][\w$]*)\s*,/.exec(body);
  return m ? m[1] : null;
}

/** 构造映射块（缩进沿用 Object.assign 那行）。 */
function mappingBlock(body, varName) {
  const assignLine = body.split('\n').find((l) => /Object\.assign\s*\(/.test(l)) ?? '';
  const indent = /^(\s*)/.exec(assignLine)[1];
  const rows = [
    `if (patch.errorKind !== undefined) (${varName} as unknown as Record<string, unknown>).error_kind = patch.errorKind;`,
    `if (patch.errorMsg !== undefined) (${varName} as unknown as Record<string, unknown>).error_msg = patch.errorMsg;`,
    `if (patch.resultRef !== undefined) (${varName} as unknown as Record<string, unknown>).result_ref = patch.resultRef;`,
    `if (patch.resultSummary !== undefined) (${varName} as unknown as Record<string, unknown>).result_summary = patch.resultSummary;`,
  ];
  return rows.map((r) => `${indent}${r}`).join('\n');
}

const report = [];
for (const rel of FILES) {
  const file = path.join(ROOT, rel);
  let src = readFileSync(file, 'utf8');
  if (/\.error_kind\s*=/.test(src)) {
    report.push({ file: rel, action: 'skip (already mapped)' });
    continue;
  }
  const r = stubRange(src);
  if (!r) {
    report.push({ file: rel, action: 'FAIL: no markFinished stub found' });
    continue;
  }
  const varName = rowVar(r.body);
  if (!varName) {
    report.push({ file: rel, action: 'FAIL: no Object.assign row var' });
    continue;
  }
  // 插到 Object.assign 那行之后
  const lines = r.body.split('\n');
  const idx = lines.findIndex((l) => /Object\.assign\s*\(/.test(l));
  if (idx < 0) {
    report.push({ file: rel, action: 'FAIL: no assign line in stub body' });
    continue;
  }
  const block = mappingBlock(r.body, varName);
  lines.splice(idx + 1, 0, block);
  const newBody = lines.join('\n');
  src = src.slice(0, r.start) + newBody + src.slice(r.end + 1);
  writeFileSync(file, src, 'utf8');
  report.push({ file: rel, action: `mapped (var=${varName})` });
}

for (const r of report) console.log(`${r.action.padEnd(34)} ${r.file}`);
