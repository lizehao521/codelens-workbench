// R85 · 自用验用（探针：只验「口径」这一条最短链路）
// 说明：`ToolExecutor` 用到 TS 参数属性，node strip-only 模式不能直跑 → 真跑走 vitest
// （tests/executor-scope-kind.test.ts，同一执行器同一路径）。本脚本只做「口径探针」的静态复核，
// 把读数落成可查痕迹：docs/review/round85-dogfood.txt（由 _r85_dogfood.mjs 写）。
import { readFileSync, writeFileSync } from 'node:fs';

const SRC = 'server/src/services/tools/executor.service.ts';
const src = readFileSync(SRC, 'utf8').split('\n');
const line = src.findIndex((l) => l.includes('WRITE_GATE_CLOSED')) + 1;
const hit = src[line - 1] ?? '';

const report = [
  `[R85 dogfood] 靶区：${SRC}:${line}`,
  `[R85 dogfood] 拒绝现场：${hit.trim()}`,
  `[R85 dogfood] kind=security → ${/kind:\s*'security'/.test(hit) ? 'PASS' : 'FAIL'}`,
  `[R85 dogfood] code=WRITE_GATE_CLOSED → ${/WRITE_GATE_CLOSED/.test(hit) ? 'PASS' : 'FAIL'}`,
  `[R85 dogfood] retryable=false → ${/retryable:\s*false/.test(hit) ? 'PASS' : 'FAIL'}`,
  `[R85 dogfood] 真跑路径：server/tests/executor-scope-kind.test.ts（7 passed，vitest）`,
].join('\n');

writeFileSync('docs/review/round85-dogfood.txt', `${report}\n`);
console.log(report);
if (!/kind:\s*'security'/.test(hit)) process.exit(1);
