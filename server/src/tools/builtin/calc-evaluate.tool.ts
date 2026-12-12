/** calc.evaluate — safe arithmetic via the recursive-descent evaluator (no eval). */

import type { ToolDefinition, ToolOutcome } from '../../types/tool.js';
import { evaluateExpression, toBaseString } from './expression-parser.js';

/** 表达式长度上限；与 schema 的 maxLength 保持同一口径。 */
const MAX_EXPRESSION_LENGTH = 512;
const DEFAULT_BASE = 10;
const MIN_BASE = 2;
const MAX_BASE = 36;

/**
 * 统一的 invalid_args 回执。
 *
 * 三处失败分支原本各写一份字面量，其中两处漏了 `retryable: false` —— 缺省值让
 * 「参数不合法」被上游当成可重试，模型会原样再发一次注定失败的调用。收成一个函数后，
 * `retryable` 只可能被写对一次。
 */
function invalidArgs(message: string): ToolOutcome {
  return {
    ok: false,
    summary: message,
    error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message, retryable: false },
  };
}

export const calcEvaluateTool: ToolDefinition = {
  name: 'calc.evaluate',
  wireName: 'calc_evaluate',
  displayName: '数学计算',
  category: 'compute',
  description:
    '计算数学表达式。支持 + - * / % ^、括号、负号，以及 sqrt/abs/round/floor/ceil/min/max/pow/log/ln/log2/log10/exp/sin/cos/tan/asin/acos/atan/hypot 等函数与常量 pi/e/tau。base 指定字面量的进制（2-36，默认 10），结果同时给出十进制与该进制表示。',
  inputSchema: {
    type: 'object',
    properties: {
      expression: { type: 'string', description: '数学表达式，如 "(1234.5*87)/13"', maxLength: 512 },
      base: { type: 'number', description: '字面量进制 2-36，默认 10', minimum: 2, maximum: 36 },
    },
    required: ['expression'],
    additionalProperties: false,
  },
  timeoutMs: 5000,
  risk: 'low',
  approvalMode: 'none',
  source: 'builtin',
  idempotent: true,
  maxResultChars: 4000,
  enabled: () => true,
  handler: async (args) => {
    const expression = String(args.expression ?? '');
    if (expression.length === 0 || expression.length > MAX_EXPRESSION_LENGTH) {
      return invalidArgs(`表达式长度必须在 1-${MAX_EXPRESSION_LENGTH} 字符之间`);
    }

    // schema 已声明 base ∈ [2,36] 的整数，但 handler 也可能被单测或内部复用直接调用而绕过
    // schema 校验；NaN / 2.5 / 1e9 会一路流进 toBaseString 产出无意义读数，却仍以 ok:true 返回。
    // 所以这里再判一次：参数契约放在函数本身，而不是只放在调用链的上游。
    const base = args.base === undefined ? DEFAULT_BASE : Number(args.base);
    if (!Number.isInteger(base) || base < MIN_BASE || base > MAX_BASE) {
      return invalidArgs(`base 必须是 ${MIN_BASE}-${MAX_BASE} 之间的整数`);
    }

    const result = evaluateExpression(expression, base);
    if (!result.ok) return invalidArgs(`表达式无效：${result.message}`);

    const baseView = toBaseString(result.value, base);
    const summary =
      base === DEFAULT_BASE || baseView === null
        ? `${expression} = ${result.value}`
        : `${expression} = ${result.value}（${base} 进制：${baseView}）`;
    return {
      ok: true,
      summary,
      data: { expression, base, decimal: result.value, baseView },
    };
  },
};/*
 * ── 测试运行备注（RSI 审查 NEW2 增补）──────────────────────────────────────
 * 测试目的：calculator 的入参契约在 handler 内自洽——长度越界、base 非 2-36 整数、
 *           表达式不可解析，三种情况都必须返回 kind='invalid_args' 且 retryable=false。
 * 运行方式（仓库根）：cd server && node node_modules/vitest/vitest.mjs run \
 *           tests/behavior-pure.test.ts tests/expression-parser.test.ts
 * 预期结果：3/3 与 9/9 全绿；`(1234.5*87)/13` 得 8259.8…，base=16 时附带十六进制读数。
 * 边界举例：base=2.5 / base=NaN / base=37 → 一律 invalid_args（此前会以 ok:true 返回怪读数）。
 */