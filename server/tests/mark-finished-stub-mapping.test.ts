/**
 * R91-C1 判据 —— `markFinished` 测试桩必须做「驼峰 patch → 下划线列」映射（R85-C2 批量同构）。
 *
 * 背景：`ToolCallRepository.markFinished(id, fields)` 的入参是**驼峰**键名
 * （`errorKind` / `errorMsg` / `resultRef` / `resultSummary` / `truncated`），
 * 而 `ToolCallRow` 的列是**下划线**（`error_kind` / `error_msg` / `result_ref` / `result_summary`）。
 * 桩里若直接 `Object.assign(r, patch)`，断言 `row.error_kind` 永远读到 `null` —— 这是**假绿**源：
 * 判据写了、看着是绿的，但读的是根本没被写过的列。
 *
 * 轮 85（R84-C2）只在自己新建的 `executor-scope-kind.test.ts` 里补了映射，
 * 轮 85 记录把剩余缺口登记为 **R85-C2**（测试基建债）。本轮实测：**12 个文件**仍有缺口
 * （`scripts/_r91_facts.mjs` 实测，含 `executor-scope-marker.test.ts` / `executor.service.test.ts` 等）。
 * 按 §5.5「批量同构豁免」（同一契约、同一模式、同一验收方式，N ≥ 3 自动适用）合并为 1 张单。
 *
 * 判据：
 *   ① 零缺口：全 `server/tests/**\/*.test.ts` 中，凡有 `markFinished` 桩且用 `Object.assign`
 *      的行式桩，其函数体必须做了驼峰→下划线映射（内联 `.error_kind =` 或调用共享 helper
 *      `applyCamelToSnake(...)` 均算）—— **不许有任何遗漏文件**；
 *   ② 反向：已映射的文件必须同时映射 `errorKind`（不是只写了 `error_kind = patch.errorKind` 之外的别的东西）；
 *   ③ 真值（防止本判据自己变永真）：把一个桩人为改回 `Object.assign` 形态，探针必须判它为缺口；
 *   ④ 不误伤：`=> undefined` 的空桩（不落行）不算缺口。
 *
 * 之所以单开文件：本判据读的是「全仓测试文件的桩形态」，不属于任何一个既有测试文件的职责。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const TESTS_DIR = path.resolve(import.meta.dirname, '..', 'tests');
/** 本判据文件自身含「反例字符串」，不参与扫描（否则自指）。 */
const SELF = 'mark-finished-stub-mapping.test.ts';

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (name.endsWith('.test.ts')) out.push(p);
  }
  return out;
}

/** 截取每个 `markFinished:` 桩的函数体（括号配对）。 */
export function stubBodies(src: string): string[] {
  const bodies: string[] = [];
  const re = /markFinished\s*:\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    const braceStart = src.indexOf('{', src.indexOf(')', m.index));
    if (braceStart < 0) continue;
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
    if (end > 0) bodies.push(src.slice(braceStart, end + 1));
  }
  return bodies;
}

/** 一个桩是不是「行式桩」：把 patch 落到了行上（Object.assign / 显式赋值）。 */
function isRowStub(body: string): boolean {
  return /Object\.assign\s*\(/.test(body);
}

/** 一个行式桩是否做了驼峰→下划线映射（内联写法或调用共享 helper 均算）。 */
function mapsCamelToSnake(body: string): boolean {
  return /\.error_kind\s*=/.test(body) || /applyCamelToSnake\s*\(/.test(body);
}

interface StubFinding {
  file: string;
  gap: boolean;
  mapped: boolean;
  rowStub: boolean;
}

function scan(): StubFinding[] {
  const findings: StubFinding[] = [];
  for (const file of walk(TESTS_DIR)) {
    const rel = path.relative(TESTS_DIR, file).split(path.sep).join('/');
    if (rel === SELF) continue;
    const src = readFileSync(file, 'utf8');
    const bodies = stubBodies(src);
    if (bodies.length === 0) continue;
    const rowStub = bodies.some(isRowStub);
    const mapped = bodies.some(mapsCamelToSnake);
    findings.push({
      file: path.relative(TESTS_DIR, file).split(path.sep).join('/'),
      rowStub,
      mapped,
      gap: rowStub && !mapped,
    });
  }
  return findings;
}

describe('R91-C1 · markFinished 测试桩必须做驼峰 patch → 下划线列映射', () => {
  it('① 零缺口：全仓测试文件里没有任何「行式桩但没映射」的文件', () => {
    const gaps = scan().filter((f) => f.gap).map((f) => f.file);
    expect(gaps).toEqual([]);
  });

  it('② 已映射清单非空（本判据不是靠「一个桩都没有」过的）', () => {
    const mapped = scan().filter((f) => f.mapped).map((f) => f.file);
    expect(mapped.length).toBeGreaterThanOrEqual(2);
    expect(mapped).toContain('executor-scope-kind.test.ts');
  });

  it('③ 探针不永真：把桩改回纯 Object.assign 形态，必须被判为缺口', () => {
    const broken = `
      markFinished: (id: string, patch: Partial<ToolCallRow>) => {
        const r = rows.find((x) => x.id === id);
        if (r) Object.assign(r, patch);
      },`;
    const bodies = stubBodies(broken);
    expect(bodies.length).toBe(1);
    expect(isRowStub(bodies[0])).toBe(true);
    expect(mapsCamelToSnake(bodies[0])).toBe(false);
  });

  it('④ 不误伤：`=> undefined` 空桩不算缺口（它不落行）', () => {
    const noop = `markFinished: () => undefined,`;
    const bodies = stubBodies(noop);
    // 没有函数体花括号时 stubBodies 不产出条目；即使产出，也不该被当行式桩
    for (const b of bodies) expect(isRowStub(b)).toBe(false);
    expect(bodies.length).toBe(0);
  });
});
