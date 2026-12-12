/**
 * Recursive-descent expression evaluator for calc.evaluate.
 * No eval / new Function: the grammar is fixed, numbers are parsed in the requested
 * base, and every operation is bounded. Grammar:
 *
 *   expr    := term (('+' | '-') term)*
 *   term    := factor (('*' | '/' | '%') factor)*
 *   factor  := unary ('^' factor)?            // right associative
 *   unary   := ('-' | '+') unary | primary
 *   primary := number | constant | func '(' expr (',' expr)* ')' | '(' expr ')'
 */

import {
  CONSTANTS,
  FUNCTIONS,
  MAX_TERMS,
  digitValue,
  roundTo,
  type EvalError,
  type EvalResult,
} from "./expression-symbols.js";
export { toBaseString, type EvalError, type EvalResult } from "./expression-symbols.js";

class Parser {
  private pos = 0;
  private terms = 0;

  constructor(
    private readonly input: string,
    private readonly base: number,
  ) {}

  parse(): EvalResult {
    this.skipSpaces();
    if (this.pos >= this.input.length) {
      return { ok: false, error: 'EMPTY_EXPRESSION', message: '表达式为空' };
    }
    const value = this.parseExpr();
    // fail() is the only writer of ok=false and it always captures failure.
    if (!this.ok) return this.failure!;
    this.skipSpaces();
    if (this.pos < this.input.length) {
      return { ok: false, error: 'UNEXPECTED_CHAR', message: `无法解析的字符 "${this.input[this.pos]}"`, position: this.pos };
    }
    if (!Number.isFinite(value)) {
      return { ok: false, error: 'RESULT_NOT_FINITE', message: '计算结果不是有限数' };
    }
    return { ok: true, value };
  }

  private ok = true;
  /** The failure result captured by fail(); parse() returns it when !ok. */
  private failure: EvalResult | null = null;

  private fail(result: EvalResult): number {
    this.ok = false;
    this.failure = result;
    return 0;
  }

  private skipSpaces(): void {
    while (this.pos < this.input.length && /\s/.test(this.input[this.pos]!)) this.pos += 1;
  }

  private peek(): string | undefined {
    return this.input[this.pos];
  }

  private eat(token: string): boolean {
    this.skipSpaces();
    if (this.input.startsWith(token, this.pos)) {
      this.pos += token.length;
      return true;
    }
    return false;
  }

  private parseExpr(): number {
    let left = this.parseTerm();
    if (!this.ok) return left;
    for (;;) {
      this.skipSpaces();
      const ch = this.peek();
      if (ch === '+' || ch === '-') {
        this.pos += 1;
        const right = this.parseTerm();
        if (!this.ok) return 0;
        left = ch === '+' ? left + right : left - right;
      } else break;
    }
    return left;
  }

  private parseTerm(): number {
    let left = this.parseFactor();
    if (!this.ok) return left;
    for (;;) {
      this.skipSpaces();
      const ch = this.peek();
      if (ch === '*' || ch === '/' || ch === '%') {
        this.pos += 1;
        const right = this.parseFactor();
        if (!this.ok) return 0;
        if (ch === '*') left = left * right;
        else {
          if (right === 0) {
            this.fail({ ok: false, error: 'DIVISION_BY_ZERO', message: '除数不能为 0' });
            return 0;
          }
          left = ch === '/' ? left / right : left % right;
        }
      } else break;
    }
    return left;
  }

  private parseFactor(): number {
    const baseValue = this.parseUnary();
    if (!this.ok) return baseValue;
    this.skipSpaces();
    if (this.peek() === '^') {
      this.pos += 1;
      const exponent = this.parseFactor(); // right associative
      if (!this.ok) return 0;
      return baseValue ** exponent;
    }
    return baseValue;
  }

  private parseUnary(): number {
    this.skipSpaces();
    const ch = this.peek();
    if (ch === '-' || ch === '+') {
      this.pos += 1;
      const value = this.parseUnary();
      if (!this.ok) return 0;
      return ch === '-' ? -value : value;
    }
    return this.parsePrimary();
  }

  private parsePrimary(): number {
    this.terms += 1;
    if (this.terms > MAX_TERMS) {
      this.fail({ ok: false, error: 'TOO_MANY_TERMS', message: '表达式项数超出上限' });
      return 0;
    }
    this.skipSpaces();
    const ch = this.peek();
    if (ch === undefined) {
      this.fail({ ok: false, error: 'UNEXPECTED_END', message: '表达式意外结束' });
      return 0;
    }
    if (ch === '(') {
      this.pos += 1;
      const value = this.parseExpr();
      if (!this.ok) return 0;
      if (!this.eat(')')) {
        this.fail({ ok: false, error: 'UNEXPECTED_CHAR', message: '缺少右括号 ")"' });
        return 0;
      }
      return value;
    }
    if (/[0-9a-zA-Z.]/.test(ch)) return this.parseNumberOrCallable();
    this.fail({ ok: false, error: 'UNEXPECTED_CHAR', message: `无法解析的字符 "${ch}"`, position: this.pos });
    return 0;
  }

  private parseNumberOrCallable(): number {
    const start = this.pos;
    while (this.pos < this.input.length) {
      const c = this.input[this.pos]!;
      if (/[0-9a-zA-Z_.]/.test(c)) {
        this.pos += 1;
        continue;
      }
      // 指数符号：只在 `e` / `E` 之后把 `+` / `-` 收进同一个字面量（`1.5e-3`）。
      // 不收的话 `1e-3` 会被切成 `1e` + `-3` 两段，指数永远解析不出来（NEW17 实测踩到）。
      if ((c === '+' || c === '-') && /[eE]/.test(this.input[this.pos - 1] ?? '')) {
        this.pos += 1;
        continue;
      }
      break;
    }
    let word = this.input.slice(start, this.pos);
    this.skipSpaces();

    if (this.peek() === '(') {
      // Function call
      const fn = FUNCTIONS[word.toLowerCase()];
      if (!fn) {
        // NEW17：`2(3)` 的真实意图是乘法。报「未知函数 "2"」会把用户引向错误方向
        // （以为要装函数），所以数字打头时单独给一条「隐式乘法不支持」的诊断。
        const looksNumeric = /^\d+(?:\.\d+)?$/.test(word);
        this.fail({
          ok: false,
          error: 'UNKNOWN_FUNCTION',
          message: looksNumeric ? `"${word}" 是数字而不是函数名；隐式乘法不被支持，请写成 ${word}*(` : `未知函数 "${word}"`,
        });
        return 0;
      }
      this.pos += 1; // consume '('
      const args: number[] = [];
      this.skipSpaces();
      if (this.peek() !== ')') {
        for (;;) {
          const arg = this.parseExpr();
          if (!this.ok) return 0;
          args.push(arg);
          this.skipSpaces();
          if (this.eat(',')) continue;
          break;
        }
      }
      if (!this.eat(')')) {
        this.fail({ ok: false, error: 'UNEXPECTED_CHAR', message: `函数 ${word} 缺少右括号` });
        return 0;
      }
      const arityOk =
        typeof fn.arity === 'number'
          ? args.length === fn.arity
          : args.length >= fn.arity[0] && args.length <= fn.arity[1];
      if (!arityOk) {
        this.fail({
          ok: false,
          error: 'UNKNOWN_FUNCTION',
          message: `函数 ${word} 参数个数不符（期望 ${fn.arity}，收到 ${args.length}）`,
        });
        return 0;
      }
      return fn.fn(args);
    }

    // Base 10 only: in non-decimal bases e/pi are digits, parsed like "1e" below.
    const constant = this.base === 10 ? CONSTANTS[word.toLowerCase()] : undefined;
    if (constant !== undefined) return constant;

    // 科学计数法（`1e3` / `1.5e-3`）：仅当 e/E 不是该进制的数字时才借用（base ≤ 14）。
    // base ≥ 15（十六进制等）里 e 是合法数字，`1e3` 必须继续按 0x1e3 解析 —— 那里不启用。
    let exponent = 0;
    if (this.base <= 14) {
      const markerIndex = word.search(/[eE]/);
      if (markerIndex >= 0) {
        const mantissa = word.slice(0, markerIndex);
        const exponentText = word.slice(markerIndex + 1);
        if (mantissa === '' || !/^[+-]?\d+$/.test(exponentText)) {
          this.fail({ ok: false, error: 'INVALID_NUMBER', message: `指数写法不合法："${word}"`, position: start });
          return 0;
        }
        word = mantissa;
        exponent = Number(exponentText);
      }
    }

    // Number literal in the requested base
    if (this.base === 10 && (word === '.' || word === '')) {
      this.fail({ ok: false, error: 'INVALID_NUMBER', message: '数字格式不合法', position: start });
      return 0;
    }
    let intPart = word;
    let fracPart = '';
    const dotIndex = word.indexOf('.');
    if (dotIndex >= 0) {
      intPart = word.slice(0, dotIndex);
      fracPart = word.slice(dotIndex + 1);
      if (fracPart.includes('.')) {
        this.fail({ ok: false, error: 'INVALID_NUMBER', message: '数字格式不合法', position: start });
        return 0;
      }
    }
    let value = 0;
    for (const ch of intPart) {
      const digit = digitValue(ch, this.base);
      if (digit < 0) {
        this.fail({ ok: false, error: 'INVALID_NUMBER', message: `"${ch}" 不是 ${this.base} 进制的有效数字`, position: start });
        return 0;
      }
      value = value * this.base + digit;
    }
    let scale = 1 / this.base;
    for (const ch of fracPart) {
      const digit = digitValue(ch, this.base);
      if (digit < 0) {
        this.fail({ ok: false, error: 'INVALID_NUMBER', message: `"${ch}" 不是 ${this.base} 进制的有效数字`, position: start });
        return 0;
      }
      value += digit * scale;
      scale /= this.base;
    }
    if (intPart === '' && fracPart === '') {
      this.fail({ ok: false, error: 'INVALID_NUMBER', message: '数字格式不合法', position: start });
      return 0;
    }
    // 指数按「本进制」换算：base 10 下 `1e3`=1000；base 2 下 `101e3`=5×2³=40。
    // 溢出成 Infinity 时不在这里报错 —— 由 parse() 统一转成 RESULT_NOT_FINITE。
    return exponent === 0 ? value : value * this.base ** exponent;
  }
}

export function evaluateExpression(expression: string, base = 10): EvalResult {
  if (base < 2 || base > 36 || !Number.isInteger(base)) {
    return { ok: false, error: 'INVALID_NUMBER', message: '进制必须在 2-36 之间' };
  }
  const parser = new Parser(expression, base);
  const result = parser.parse();
  return result;
}

/*
 * ── 测试运行备注（NEW17 / 审查项 3.1、3.2：数字字面量与诊断文案）─────────────────
 * 测试目的：
 *   1. 科学计数法：`1e3`→1000、`1.5e-3`→0.0015、`101e3`(base=2)→40；
 *      `1e309`→RESULT_NOT_FINITE（溢出不许静默返回 Infinity）；
 *      `1e`/`1e+` → INVALID_NUMBER（指数体不合法）。
 *   2. 进制退化不变：base=16 时 `1e3` 仍按十六进制解析（=483），不许被指数逻辑吃掉。
 *   3. 诊断文案：`2(3)` 仍报 UNKNOWN_FUNCTION（语义未变），但 message 必须点名
 *      「是数字而不是函数名」并给出 `2*(` 的写法建议。
 * 运行方式（仓库根，Node ≥22.6 直跑 TS，无需 tsx）：
 *   cd server && node --experimental-strip-types --input-type=module -e "import('./src/tools/builtin/expression-parser.ts').then(m=>{for(const [e,b] of [['1e3',10],['1.5e-3',10],['101e3',2],['1e309',10],['1e',10],['1e3',16],['2(3)',10]]) console.log(e,'base'+b,JSON.stringify(m.evaluateExpression(e,b)));})"
 * 预期结果（NEW17 实测口径）：1000 / 0.0015 / 40 / RESULT_NOT_FINITE / INVALID_NUMBER /
 *   483（base16 走十六进制）/ UNKNOWN_FUNCTION（文案含「是数字而不是函数名」）。
 * 既有用例（回归闸，必须全绿）：
 *   cd server && npx vitest run tests/expression-parser.test.ts
 *   预期：全部通过（含 `2^3^2`=512、`-5`、`--5`、`3*-2`、除零、项数上限、任意进制）。
 * 口径说明（不改的既有约定）：`-2^2` 仍等于 4 —— 语法头 `factor := unary ('^' factor)?`
 *   明确规定一元负号先结合；本轮只补科学计数法与文案，不动这条语义。
 */