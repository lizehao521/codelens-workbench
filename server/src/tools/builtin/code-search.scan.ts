/**
 * `code.search` 的匹配与归并（纯函数、无 IO）。
 *
 * 为什么独立成模块：
 *  1. **可复现性**：旧实现把所有命中 push 进共享数组再截断，于是「返回前 N 处」取决于
 *     并发读文件的完成顺序 —— 同一查询两次运行的输出可能不同（证据不可复现、测试抖动）。
 *     这里把「单文件命中」与「按路径归并」分开，使结果成为查询的确定函数。
 *  2. 行数棘轮：工具文件已在 300 行上限附近，匹配细节搬出来后新增的输入闸才有位置落。
 *
 * 契约：`regex` 不得带 `g`/`y` 标志（`RegExp.prototype.test` 对全局正则有 `lastIndex` 状态，
 * 逐行复用会漏配 —— 调用方构造 `searchRegex` 时就已限定 flags 为 '' 或 'i'）。
 */

export interface SearchHit {
  file: string;
  line: number;
  text: string;
}

export interface FileScanResult {
  /** 本文件命中（至多 `cap` 条，用于控制内存；`matched` 才是真实命中数）。 */
  hits: SearchHit[];
  /** 本文件真实命中数（不受 `cap` 影响）。 */
  matched: number;
}

/** 逐行匹配单个文件。行号从 1 起，`text` 保留整行原文（trim 由上层决定）。 */
export function scanFileHits(file: string, content: string, regex: RegExp, cap: number): FileScanResult {
  const hits: SearchHit[] = [];
  let matched = 0;
  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!; // split('\n') 不会产生稀疏数组
    if (regex.test(line)) {
      matched += 1;
      if (hits.length < cap) hits.push({ file, line: i + 1, text: line });
    }
  }
  return { hits, matched };
}

/** 按文件路径稳定排序后归并，截断到 `cap`；同一组输入恒得同一输出。 */
export function mergeFileHits(
  perFile: ReadonlyArray<{ file: string; hits: SearchHit[] }>,
  cap: number,
): SearchHit[] {
  const ordered = [...perFile].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  const merged: SearchHit[] = [];
  for (const entry of ordered) {
    for (const hit of entry.hits) {
      if (merged.length >= cap) return merged;
      merged.push(hit);
    }
  }
  return merged;
}

/*
 * ── 测试运行备注 ────────────────────────────────────────────────────────────
 * 测试目的：`mergeFileHits` 对同一输入的输出必须与**传入顺序**无关（旧实现在这里抖），
 *           `scanFileHits` 的 `matched` 不受 `cap` 影响（否则 summary 里的「命中 N 处」会少报）。
 * 运行方式（仓库根）：
 *   cd server && npx vitest run tests/self-upgrade/code-search.test.ts   # 29 例，含单文件/目录/二进制/大小上限
 *   纯函数探针（Node ≥22.6）：
 *   cd server && node --experimental-strip-types --input-type=module -e "import('./src/tools/builtin/code-search.scan.ts').then(m=>{const a={file:'b.ts',hits:[{file:'b.ts',line:1,text:'x'}]};const b={file:'a.ts',hits:[{file:'a.ts',line:2,text:'y'}]};console.log(JSON.stringify(m.mergeFileHits([a,b],5)), JSON.stringify(m.mergeFileHits([b,a],5)));})"
 * 预期结果：两次输出完全相同，且顺序为 `a.ts:2` → `b.ts:1`（按路径，不是按入参顺序）。
 */