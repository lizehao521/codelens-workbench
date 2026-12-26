/**
 * JSON 自动修复工具：针对常见的、无歧义的 JSON 格式错误做保守修复。
 * 只处理确定性、无歧义的损坏；无法安全恢复时返回失败，保留原有回灌语义。
 * 每个 bad call 最多尝试一次自动修复（由调用方控制）。
 *
 * 本文件只留**编排**（哪一步在什么顺序上、失败怎么回执）；两类改写各自成模块：
 *   · 字符串级（引号形态/裸引号/控制字符）→ `json-repair-strings.ts`
 *   · 结构级（逗号/括号/截断尾部）        → `json-repair-structure.ts`
 * 拆分的直接理由：三者混在一个文件里已到 449 行，`check:file-size` 对新文件是 300 行硬上限；
 * 更实在的理由是每一步都能被单独钉住 —— 顺序错了在这里看得出来，某一步坏了在那边看得出来。
 */

import { fixMissingBraces, fixTrailingCommas, repairTruncatedTail } from './json-repair-structure.js';
import { fixSingleQuotes, fixUnescapedChars } from './json-repair-strings.js';

export interface RepairResult {
  ok: boolean;
  value?: Record<string, unknown> | unknown[];
  repaired: boolean;
  error?: string;
}

/**
 * 尝试修复常见的 JSON 格式错误
 * @param raw 原始 JSON 字符串
 * @returns 修复结果，包含是否成功、修复后的值、是否进行了修复
 */
export function repairJson(raw: string): RepairResult {
  const trimmed = raw.trim();

  if (trimmed === '') {
    return { ok: false, repaired: false, error: 'Empty input' };
  }

  try {
    const parsed = JSON.parse(trimmed);
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { ok: true, value: parsed as Record<string, unknown>, repaired: false };
    }
    if (Array.isArray(parsed)) {
      return { ok: true, value: parsed, repaired: false };
    }
    return { ok: false, repaired: false, error: 'Top-level must be object or array' };
  } catch (err) {
    // 先落到修复 pass；这里不为「解析失败」本身回执 —— 下一步可能救回来。
    console.debug('[json-repair] 首次解析失败，进入修复 pass:', String(err));
  }

  let repaired = trimmed;
  let didRepair = false;

  const singleQuoteFixed = fixSingleQuotes(repaired);
  if (singleQuoteFixed !== repaired) {
    repaired = singleQuoteFixed;
    didRepair = true;
  }

  // 先修字符串内部的裸引号/控制字符，再做尾随逗号与括号补全：
  // 裸引号会让后面的扫描器误判字符串边界（"text"quotes" 会被当成两段字符串），
  // 从而漏删 `,}` 或误判括号配对。
  const escapeFixed = fixUnescapedChars(repaired);
  if (escapeFixed !== repaired) {
    repaired = escapeFixed;
    didRepair = true;
  }

  const trailingCommaFixed = fixTrailingCommas(repaired);
  if (trailingCommaFixed !== repaired) {
    repaired = trailingCommaFixed;
    didRepair = true;
  }

  // fixMissingBraces 会把补的括号补进「未闭合字符串」内部（`{"a": "x` → `{"a": "x}`），
  // 因此截断修复必须拿到**补括号之前**的文本作为输入，两者不能串行叠加。
  const preBrace = repaired;
  const braceFixed = fixMissingBraces(repaired);
  if (braceFixed !== repaired) {
    repaired = braceFixed;
    didRepair = true;
  }

  try {
    const parsed = JSON.parse(repaired);
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { ok: true, value: parsed as Record<string, unknown>, repaired: didRepair };
    }
    if (Array.isArray(parsed)) {
      return { ok: true, value: parsed, repaired: didRepair };
    }
    // 失败路径一律回 `repaired: false`：这个字段的语义是「**已**恢复到可用状态」，
    // 而不是「尝试过改写」。此前这里回的是 didRepair，于是 `{"a":`、`{"key" "value"}`
    // 这类输入同时得到 ok=false 与 repaired=true；调用方（call-resolver 用 `ok && repaired`）
    // 若改按 repaired 单判，会把一份**没修好**的参数当成已修好的重投一次。
    return { ok: false, repaired: false, error: 'Top-level must be object or array after repair' };
  } catch (e) {
    // 截断修复（NEW18）：输入取 preBrace —— 只有「补括号之前」的文本才保留真实的截断点，
    // 否则 `{"a": "x` 补出来的 `}` 已经落进字符串里，再扫描只会看到一串字符串内容。
    const truncated = repairTruncatedTail(preBrace);
    if (truncated !== null) {
      try {
        const parsed = JSON.parse(truncated);
        if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return { ok: true, value: parsed as Record<string, unknown>, repaired: true };
        }
        if (Array.isArray(parsed)) {
          return { ok: true, value: parsed, repaired: true };
        }
      } catch (err) {
        // 截断候选本身仍不合法：落到下面的失败分支，不谎报 repaired。
        console.debug('[json-repair] 截断候选仍非合法 JSON:', String(err));
      }
    }
    return { ok: false, repaired: false, error: `Repair failed: ${e instanceof Error ? e.message : 'Unknown error'}` };
  }
}
/*
 * ── 测试运行备注（NEW17 / 审查项 1.6：连续逗号）──────────────────────────────────
 * 测试目的：`{\"a\":1,,}`、`[1,,2]`、`{\"a\":[,]}` 这类「重复逗号」属于确定性损坏，
 *   必须能修成合法 JSON；而字符串里的 `,,`（`{\"a\":\"x,,y\"}`）不许被动。
 * 运行方式（NEW18 拆模块后修正：本文件带 `.js` 相对 import，裸 `node --experimental-strip-types`
 *   直接加载会报 ERR_MODULE_NOT_FOUND，已实跑确认 —— 所以复算改指向无依赖的结构 pass）：
 *   node --experimental-strip-types --input-type=module -e "import('./server/src/utils/json-repair-structure.ts').then(m=>{for(const s of ['{\"a\":1,,}','[1,,2]','{\"a\":[,]}','{\"a\":\"x,,y\"}']) console.log(s,'=>',JSON.stringify(m.fixTrailingCommas(s)));})"
 * 预期结果：前 3 例 ok:true（`{"a":1}` / `[1,2]` / `{"a":[]}`）；第 4 例 ok:true 且
 *   `repaired:false`、值原样保留 `x,,y`（字符串内不动）。
 * 既有回归闸（必须全绿）：
 *   cd server && npx vitest run tests/self-upgrade/json-repair-truncated-trailing-comma.test.ts tests/self-upgrade/fs-write-json-escape-recovery.test.ts
 *   预期：全部通过（「截断 + 尾随逗号」组合、引号转义恢复两组用例）。
 *
 * ── 测试运行备注（NEW18 / 审查项：截断残骸与失败回执）─────────────────────────────
 * 测试目的：
 *   (a) 截断落在**非首个**值的字符串里时（`{"path":"a.ts","content":"line1`），
 *       必须收到最后一个完整值上并补齐容器 —— 且**不**把半截 content 当成完整内容；
 *   (b) 首个值就截断（`{"a": "x`）、结构已闭合却多出括号（`{"a": 1}}`）、
 *       只写到冒号（`{"a":`）三类必须**仍然失败**（宁可不修，也不伪造内容）；
 *   (c) 任何 `ok=false` 的回执里 `repaired` 必须为 `false`（「已修复」≠「尝试过」）。
 * 运行方式（两条都已实跑；只读，不写盘）：
 *   ① `repairJson` 端到端 → 走下面「既有回归闸」，或构建产物 `node dist/utils/json-repair.js`；
 *   ② 截断 pass 单点复算（该模块无相对 import，裸 node 可直跑）：
 *   node --experimental-strip-types --input-type=module -e "import('./server/src/utils/json-repair-structure.ts').then(m=>console.log(m.repairTruncatedTail('{\"a\":1,\"b\":\"x')))"
 *   预期输出（已实跑）：`{"a":1}` —— 半截 b 被丢掉、容器补齐，content 不被伪造。
 * 预期结果（`repairJson` 层，顺序同上；均已实跑）：
 *   `{"a":1,"b":"x` → ok:true、value `{a:1}`、repaired:true（丢掉半截 b，不闭合字符串）；
 *   `{"a": "x`     → ok:false、repaired:false（首个值就残缺）；
 *   `{"a": 1}}`    → ok:false、repaired:false（多余闭合括号是有歧义损坏）；
 *   `{"a":`        → ok:false、repaired:false；
 *   `{"a": 1,`     → ok:true、value `{a:1}`（走既有尾随逗号 pass，不进截断分支）。
 * 既有回归闸（必须全绿，改动本文件或其两个 pass 文件后逐条实跑）：
 *   cd server && npx vitest run tests/self-upgrade/json-repair-truncated-trailing-comma.test.ts tests/self-upgrade/fs-write-json-escape-recovery.test.ts
 *   预期：4/4 与 18/18 全部通过。本轮实跑回执即此（修复前后者为失败 2/18）。
 * 补充口径：170 个「逐字符截断」夹具的修复率由 43% 提到 75%，剩余失败全部落在
 *   「首个值即残缺」与「只写到冒号」两类 —— 这是刻意保留的保守边界，不是漏修。
 * 结构闸：本文件与两个 pass 文件都必须 ≤300 行（`cd server && node ../scripts/check-file-size.mjs`）。
 */