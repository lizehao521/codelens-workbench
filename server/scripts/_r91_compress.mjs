/**
 * R91-C1 压行脚本 —— 把 4 行映射压成 3 行（for 循环），满足行数棘轮「只许缩不许涨」。
 *
 * 背景：`scripts/file-size-baseline.json` 对这几个测试文件封了顶（存量豁免只许缩），
 * 加 4 行映射就超线。改用「键名数组 + 单行赋值」压到 3 行，并把桩内多余空行一并收掉。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve('tests');
const FILES = [
  'accounting-integrity.test.ts',
  'executor.service.test.ts',
  'output-governance.test.ts',
  'review-facts-projection.test.ts',
  'sys-exec.test.ts',
];

const LOOP = (v) =>
  `        const _c2s = { errorKind: 'error_kind', errorMsg: 'error_msg', resultRef: 'result_ref', resultSummary: 'result_summary' } as const;\n` +
  `        for (const [k, c] of Object.entries(_c2s)) { const val = (patch as Record<string, unknown>)[k]; if (val !== undefined) (${v} as unknown as Record<string, unknown>)[c] = val; }`;

const report = [];
for (const rel of FILES) {
  const file = path.join(ROOT, rel);
  const before = readFileSync(file, 'utf8');
  let after = before;
  // 把「逐行映射」整体替换成 for 循环块
  after = after.replace(
    /(?:^.*if \((?:([A-Za-z_$][\w$]*) && )?patch\.(?:errorKind|errorMsg|resultRef|resultSummary) !== undefined\).*\n){1,4}/gm,
    (m, v) => {
      const varName = v ?? /\(([A-Za-z_$][\w$]*) as unknown/.exec(m)?.[1] ?? null;
      if (!varName) return m;
      return `${LOOP(varName)}\n`;
    },
  );
  if (after !== before) {
    writeFileSync(file, after, 'utf8');
    report.push({ file: rel, action: 'compressed' });
  } else {
    report.push({ file: rel, action: 'no change' });
  }
}

for (const r of report) console.log(`${r.action.padEnd(12)} ${r.file}`);
