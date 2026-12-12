/**
 * JSON 修复的**字符串级**改写：引号形态、字符串内的裸引号、控制字符。
 *
 * 与 `json-repair-structure.ts` 的分工是「一层只判一类」：
 *   · 本文件只看「引号内外的字符是否合法」，不动括号与逗号；
 *   · 结构级（逗号、括号、截断）在另一个文件里，两层互不依赖，可单测。
 *
 * 为什么值得拆：这两个函数共 129 行，全是 `for` + `switch` 的状态机，
 * 和「按容器栈收尾」的结构修复混在一个文件里时，任何一侧的改动都要重读另一侧；
 * 且 `scripts/check-file-size.mjs` 的棘轮对新文件是 300 行硬上限（拆分前该文件 449 行）。
 */

/**
 * 单引号字符串 → 双引号。
 *
 * 跟踪三种状态（双引号内 / 单引号内 / 转义位），因此 `{'a': 'it\'s'}` 里的 `\'`
 * 不会被误判成字符串收尾。
 */
export function fixSingleQuotes(input: string): string {
  let result = '';
  let inDoubleQuote = false;
  let inSingleQuote = false;
  let escapeNext = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];

    if (escapeNext) {
      result += ch;
      escapeNext = false;
      continue;
    }

    if (ch === '\\') {
      result += ch;
      escapeNext = true;
      continue;
    }

    if (ch === '"' && !inSingleQuote) {
      inDoubleQuote = !inDoubleQuote;
      result += ch;
      continue;
    }

    if (ch === "'" && !inDoubleQuote) {
      if (!inSingleQuote) {
        inSingleQuote = true;
        result += '"';
      } else {
        inSingleQuote = false;
        result += '"';
      }
      continue;
    }

    result += ch;
  }

  return result;
}

/**
 * 修字符串内部的裸引号与裸控制字符（`"he said "hello""`、字符串里的真实换行）。
 *
 * 判「这个引号是结束符还是内层裸引号」的依据是它的**后继字符**：
 * 只有后面紧跟 `:` `,` `}` `]` 或输入结束才算结束；否则转义后继续留在字符串里。
 * 这条判据只依赖结构字符，不依赖语义，所以不会把 `"a,b"` 里的逗号判成结构。
 */
export function fixUnescapedChars(input: string): string {
  let result = '';
  let inString = false;
  let stringChar = '';
  let escapeNext = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];

    if (escapeNext) {
      result += ch;
      escapeNext = false;
      continue;
    }

    if (ch === '\\' && inString) {
      result += ch;
      escapeNext = true;
      continue;
    }

    if ((ch === '"' || ch === "'") && !escapeNext) {
      if (!inString) {
        inString = true;
        stringChar = ch;
        result += ch;
        continue;
      }
      if (ch === stringChar) {
        // 判断这个引号是「字符串结束」还是「字符串内部的裸引号」：
        // 只有后面紧跟结构字符（: , } ]）或输入结束才算结束。
        // 否则（如 "he said "hello"" 的内层引号）必须转义，不能当结束符。
        let j = i + 1;
        while (j < input.length && /\s/.test(input[j]!)) j += 1;
        const next = j < input.length ? input[j]! : '';
        const closes = next === '' || next === ':' || next === ',' || next === '}' || next === ']';
        if (!closes) {
          result += stringChar === '"' ? '\\"' : "\\'";
          continue;
        }
        inString = false;
        stringChar = '';
      }
      result += ch;
      continue;
    }

    if (inString && stringChar === '"') {
      switch (ch) {
        case '\n':
          result += '\\n';
          continue;
        case '\r':
          result += '\\r';
          continue;
        case '\t':
          result += '\\t';
          continue;
        case '\b':
          result += '\\b';
          continue;
        case '\f':
          result += '\\f';
          continue;
        // 反斜杠走不到这里：字符串内遇到 `\` 时，上面的分支已带 escapeNext 提前 continue
        // （否则 `\\` 会被二次转义成 `\\\\`）。原 `case '\\'` 是不可达死分支。
      }
    }

    result += ch;
  }

  return result;
}

/*
 * ── 测试运行备注（NEW18 / 字符串级 pass）─────────────────────────────────────
 * 测试目的：引号形态与转义只做**字符级**归一，不能把结构字符（`,` `:`）卷进字符串，
 *   也不能把内层裸引号当结束符 —— 这两条一旦破，后一层的逗号/括号扫描会连锁误判。
 * 运行方式（本模块无相对 import，裸 node 可直跑）：
 *   node --experimental-strip-types --input-type=module -e "import('./server/src/utils/json-repair-strings.ts').then(m=>{console.log(JSON.stringify(m.fixSingleQuotes(\"{'a': 1}\")));console.log(JSON.stringify(m.fixUnescapedChars('{\"a\": \"he said \"hi\"\"}')));})"
 * 预期结果（已实跑）：
 *   `{'a': 1}`            → `{"a": 1}`
 *   `{"a": "he said "hi""}` → `{"a": "he said \"hi\""}`（内层引号被转义，不是提前收尾）
 * 端到端闸（这两个 pass 的真实消费方在编排层）：见 `json-repair.ts` 尾部备注。
 */