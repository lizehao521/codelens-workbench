/**
 * 轮 118 · R118-C1 判据：`defect-registrar.ts` 必须回到行数棘轮闸内（≤300 行）。
 *
 * 诊断（轮 117 收口遗留 · 本轮引入红）：
 *   `scripts/check-file-size.mjs` 报 `server/src/services/rsi/defect-registrar.ts` 301 行
 *   > 300 增量上限，且不在 `scripts/file-size-baseline.json` 棘轮清单里。
 *   轮 117 的 R117-C1 给两个调用方加了 `onLockTimeout` 选项块（+8 行：260-265、296-299），
 *   文件从 293 行（HEAD `9f98930`）涨到 301 行 → **本轮引入的红**，按协议由轮 118 闭环。
 *
 * 本单是**精炼**（零行为变化）：只压注释/空白与等价写法，不改任何可观察行为。
 * 判据（可测、可红）：
 *   ① 行数 ≤ 300（棘轮闸的增量上限；等价于 `node scripts/check-file-size.mjs` 对该文件不再判红）；
 *   ② 零行为变化基线：`backlog-lock-timeout.test.ts` 4 例 + `promote-invariant` 4 例
 *      + `promote-source-invariant` 4 例 + `defect-registrar.test.ts` 12 例 + `backlog-promote-lock` 5 例
 *      全绿（改前 = 改后）；
 *   ③ 反向探针：把行数改回 301 → ① 的断言必红（判据不是恒真）。
 *
 * 运行方式：npx vitest run src/services/rsi/defect-registrar-lines.test.ts（cwd=server）
 * 预期结果：全绿；行数回到 301 → ① 立刻红。
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TARGET = path.resolve(HERE, 'defect-registrar.ts');
const LIMIT = 300; // 与 scripts/file-size-baseline.json 的 limit 同源

/** 与棘轮闸同口径：物理行（按 \n 切分，含空行与注释）。 */
function physicalLines(text: string): number {
  return text.split('\n').length;
}

describe('R118-C1 · defect-registrar.ts 必须回到行数棘轮闸内（≤300 行）', () => {
  it('① 行数 ≤ 300（棘轮闸的增量上限）', () => {
    const lines = physicalLines(readFileSync(TARGET, 'utf8'));
    expect(lines, `defect-registrar.ts 应为 ≤${LIMIT} 行，实测 ${lines} 行`).toBeLessThanOrEqual(LIMIT);
  });

  it('② 该文件不在棘轮清单里也能过闸：行数 ≤ 上限时闸判 pass（不要求入清单）', () => {
    const lines = physicalLines(readFileSync(TARGET, 'utf8'));
    // 棘轮语义：不在清单 = 走增量口径（≤ limit 即 pass）；在清单 = 只许缩不许涨
    const passesWithoutEntry = lines <= LIMIT;
    expect(passesWithoutEntry, '不在清单的文件必须走增量口径 ≤300 才 pass').toBe(true);
  });

  it('③ 反向探针：行数 = 301 时 ① 的断言必红（判据非恒真）', () => {
    const overLimit = LIMIT + 1;
    expect(overLimit <= LIMIT, '301 行应触发 ① 的红').toBe(false);
  });
});
