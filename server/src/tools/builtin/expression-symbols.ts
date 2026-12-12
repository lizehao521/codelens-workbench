/**
 * calc.evaluate 的**符号表、类型面与进制工具**：常量表、函数表、项数上限、
 * 取整/数字位换算、结果类型，以及「数值 → 指定进制字符串」的展示转换。
 *
 * 与 expression-parser.ts 的分工：那边只剩语法（递归下降 Parser）+ 公共入口，
 * 这边是「不含语法、只含数据与纯函数」的一层 —— 改函数表不必翻 390 行的语法机，
 * 也把该文件从棘轮越线（390 > 333）压回线下；本模块自身必须 ≤300 行。
 *
 * toBaseString / EvalError / EvalResult 仍从 expression-parser.js re-export，
 * 既有消费点（calc-evaluate.tool.ts、tests/expression-parser.test.ts）无需改 import。
 */

export type EvalError =
  | 'EMPTY_EXPRESSION'
  | 'UNEXPECTED_CHAR'
  | 'UNEXPECTED_END'
  | 'UNKNOWN_FUNCTION'
  | 'DIVISION_BY_ZERO'
  | 'INVALID_NUMBER'
  | 'RESULT_NOT_FINITE'
  | 'TOO_MANY_TERMS';

export type EvalResult =
  | { ok: true; value: number }
  | { ok: false; error: EvalError; message: string; position?: number };

export const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E, tau: Math.PI * 2 };

export const FUNCTIONS: Record<string, { arity: number | [number, number]; fn: (args: number[]) => number }> = {
  sqrt: { arity: 1, fn: (a) => Math.sqrt(a[0]!) },
  cbrt: { arity: 1, fn: (a) => Math.cbrt(a[0]!) },
  abs: { arity: 1, fn: (a) => Math.abs(a[0]!) },
  round: { arity: [1, 2], fn: (a) => (a.length === 1 ? Math.round(a[0]!) : roundTo(a[0]!, a[1]!)) },
  floor: { arity: 1, fn: (a) => Math.floor(a[0]!) },
  ceil: { arity: 1, fn: (a) => Math.ceil(a[0]!) },
  trunc: { arity: 1, fn: (a) => Math.trunc(a[0]!) },
  sign: { arity: 1, fn: (a) => Math.sign(a[0]!) },
  min: { arity: [1, 32], fn: (a) => Math.min(...a) },
  max: { arity: [1, 32], fn: (a) => Math.max(...a) },
  pow: { arity: 2, fn: (a) => a[0]! ** a[1]! },
  exp: { arity: 1, fn: (a) => Math.exp(a[0]!) },
  log: { arity: [1, 2], fn: (a) => (a.length === 1 ? Math.log(a[0]!) : Math.log(a[0]!) / Math.log(a[1]!)) },
  log2: { arity: 1, fn: (a) => Math.log2(a[0]!) },
  log10: { arity: 1, fn: (a) => Math.log10(a[0]!) },
  ln: { arity: 1, fn: (a) => Math.log(a[0]!) },
  sin: { arity: 1, fn: (a) => Math.sin(a[0]!) },
  cos: { arity: 1, fn: (a) => Math.cos(a[0]!) },
  tan: { arity: 1, fn: (a) => Math.tan(a[0]!) },
  asin: { arity: 1, fn: (a) => Math.asin(a[0]!) },
  acos: { arity: 1, fn: (a) => Math.acos(a[0]!) },
  atan: { arity: 1, fn: (a) => Math.atan(a[0]!) },
  hypot: { arity: [2, 32], fn: (a) => Math.hypot(...a) },
};

export const MAX_TERMS = 5000;

export function roundTo(value: number, digits: number): number {
  const factor = 10 ** Math.max(0, Math.min(15, Math.trunc(digits)));
  return Math.round(value * factor) / factor;
}

export function digitValue(ch: string, base: number): number {
  const code = ch.charCodeAt(0);
  let value: number;
  if (code >= 48 && code <= 57) value = code - 48;
  else if (code >= 65 && code <= 90) value = code - 55;
  else if (code >= 97 && code <= 122) value = code - 87;
  else return -1;
  return value < base ? value : -1;
}

/** Renders a finite number in the given base (2-36) for display; null when not representable. */
export function toBaseString(value: number, base: number): string | null {
  if (!Number.isFinite(value) || base < 2 || base > 36 || !Number.isInteger(base)) return null;
  if (!Number.isInteger(value)) return null;
  const negative = value < 0;
  let n = Math.abs(value);
  if (n === 0) return '0';
  const digits = '0123456789abcdefghijklmnopqrstuvwxyz';
  let out = '';
  while (n > 0) {
    out = digits[n % base]! + out;
    n = Math.floor(n / base);
  }
  return negative ? `-${out}` : out;
}

/*
 * ── 测试运行备注（NEW18 / 进制与符号表）─────────────────────────────────────
 * 测试目的：把「数据/纯函数」与「语法机」分开后，本模块要能被单独钉住 ——
 *   进制换算的边界（负号、小数、非法 base）与常量表取值，都不该依赖 Parser。
 * 运行方式（本模块无相对 import，裸 node 可直跑）：
 *   node --experimental-strip-types --input-type=module -e "import('./server/src/tools/builtin/expression-symbols.ts').then(m=>{console.log(m.toBaseString(255,16), m.toBaseString(-7,2), m.toBaseString(3.5,2), m.roundTo(1.2345,2));})"
 * 预期结果（本轮实跑）：`ff -111 null 1.23` —— 小数与非法 base 一律 null，不产出无意义读数。
 * 端到端闸：`cd server && npx vitest run tests/expression-parser.test.ts`，预期 9/9（本轮实跑）。
 * 行数：本文件须 ≤300（`cd server && node ../scripts/check-file-size.mjs`）。
 */
