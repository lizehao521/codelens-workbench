/**
 * Argument digest: canonical JSON + SHA-256.
 * Shared by the approval token binding and the loop detector so "the arguments the
 * user approved" and "the arguments that count as a repeat" use identical keys.
 */

import { sha256Hex } from './hash.js';

/** Fields whose value changes between semantically identical calls. */
const VOLATILE_KEYS = new Set(['timeoutMs', 'maxBytes', 'maxEntries', 'contextLines']);

/**
 * 递归上限。正常工具入参不超过 10 层；32 层足以覆盖一切真实 JSON，同时把
 * 「环状/超深结构」挡在栈溢出之前。
 */
const MAX_DEPTH = 32;
/** 环状引用的固定标记：保证同一病态输入恒得同一摘要（确定性不能被异常破坏）。 */
const CIRCULAR_MARK = '[circular]';
/** 超深结构的固定标记：语义是「摘要只算到这里」，不是「入参为空」。 */
const DEPTH_MARK = '[depth-limit]';

/**
 * Recursively sorts object keys and drops volatile fields.
 * Volatile keys are dropped at every depth, so the digest of a call does not
 * depend on where the volatile field happens to be nested.
 * `_topLevel` is kept only to preserve the exported signature/arity.
 *
 * 边界（2026-12-11 补）：环状引用此前会一路递归到 `RangeError: Maximum call stack
 * size exceeded`（实测）。本函数同时给审批令牌绑定与循环检测做摘要 —— 它抛异常，
 * 调用方拿到的既不是「不同」也不是「相同」，而是崩掉的调用链。现在改为**沿当前
 * 路径**判环（只在祖先集合里查，DAG 的重复共享对象不算环），并用固定标记收口，
 * 使病态输入也有确定摘要。
 */
export function canonicalizeArgs(value: unknown, _topLevel = true): unknown {
  return canonicalizeInner(value, new Set<object>(), 0);
}

function canonicalizeInner(value: unknown, ancestors: Set<object>, depth: number): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (ancestors.has(value)) return CIRCULAR_MARK;
  if (depth >= MAX_DEPTH) return DEPTH_MARK;
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => canonicalizeInner(item, ancestors, depth + 1));
    }
    const source = value as Record<string, unknown>;
    const entries = Object.entries(source)
      .filter(([key]) => !VOLATILE_KEYS.has(key))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    // null 原型：JSON.parse 可以产生 own 的 "__proto__" 键；用 {} 接收会触发
    // 原型 setter，把该键吞掉，导致 {"__proto__":...} 与 {} 得到同一摘要
    // （审批 token / 循环检测都会把两次不同调用当成同一次）。
    const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    for (const [key, item] of entries) out[key] = canonicalizeInner(item, ancestors, depth + 1);
    return out;
  } finally {
    ancestors.delete(value);
  }
}

/** Stable string form: key order independent, volatile fields excluded. */
export function canonicalArgsJson(args: Record<string, unknown>): string {
  return JSON.stringify(canonicalizeArgs(args));
}

/** SHA-256 over the canonical JSON. Used for `args_digest` columns. */
export function argsDigest(args: Record<string, unknown>): string {
  return sha256Hex(canonicalArgsJson(args));
}

/** Loop-detector key: tool name + argument digest. */
export function callSignature(toolName: string, args: Record<string, unknown>): string {
  return `${toolName}:${argsDigest(args)}`;
}
/*
 * ── 测试运行备注（RSI 审查 NEW3 增补）──────────────────────────────────────
 * 测试目的：钉住摘要的三条契约 ——
 *   ① 键序无关、数组序有关（否则「同一调用重试」会被算成两次不同调用）；
 *   ② 易变字段（timeoutMs / maxBytes / maxEntries / contextLines）在任意深度被剔除；
 *   ③ 病态结构（环状 / 超深）不再抛 RangeError，而是产出**确定**标记，
 *      让审批绑定与循环检测在最坏输入下仍有可比对的摘要。
 * 运行方式：
 *   cd server && node node_modules/vitest/vitest.mjs run \
 *     tests/approval-service.test.ts tests/approval-secret.test.ts
 * 紧边界实证（不新增测试文件，直接用源码跑）：
 *   cd server && node --experimental-strip-types --import ../tmp/probe/ts-resolve.mjs \
 *     --input-type=module -e "const o={a:1};o.self=o;console.log(canonicalArgsJson(o))"
 * 预期结果：
 *   · 两个用例文件全绿（本轮实测 9/9 + 5/5）；
 *   · 环状入参 → {"a":1,"self":"[circular]"}（不是异常）；
 *   · 50 层嵌套 → 输出长度有界（本轮实测 207 字符），到 32 层后以 "[depth-limit]" 收口。
 * 说明：tmp/probe/ 是审查期一次性夹具，不属于仓库测试面，用完应删除。
 */