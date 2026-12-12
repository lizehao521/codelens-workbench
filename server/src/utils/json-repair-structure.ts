/**
 * JSON 修复的**结构级**改写：逗号、括号、被截断的尾部。
 *
 * 分工：本文件只判「容器/分隔符/截断点」；引号内的字符级归一在
 * `json-repair-strings.ts`。三个函数都只依赖「扫描到的结构位置」，
 * 不解读语义，因此可以逐条单测、也可以被别的解析入口复用。
 */

/**
 * 删掉尾随逗号（含 NEW17 的「连续逗号」口径）。
 *
 * 两类都属确定性损坏：`,` 后面只可能是 `}`/`]`（多余）、输入末尾（被截断）
 * 或另一个 `,`（重复），三种都有唯一解。
 */
export function fixTrailingCommas(input: string): string {
  let result = '';
  let inString = false;
  let stringChar = '';
  let escapeNext = false;
  const chars = input.split('');

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];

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
      } else if (ch === stringChar) {
        inString = false;
        stringChar = '';
      }
      result += ch;
      continue;
    }

    if (ch === ',' && !inString) {
      let j = i + 1;
      while (j < chars.length && /\s/.test(chars[j]!)) {
        j++;
      }
      // 逗号后紧跟 ] / } ：经典尾随逗号，删除。
      // 逗号后已到输入末尾（j 越界）：被截断的尾随逗号，同样删除——
      // 否则补括号补上的 } / ] 会落在逗号之后，让这处逗号变成无法解析的 `,]` / `,}`。
      if (j >= chars.length || chars[j]! === '}' || chars[j]! === ']') {
        continue;
      }
      // NEW17：连续逗号（`{"a":1,,}` / `[1,,2]`）同样是确定性损坏，删掉重复的那一个。
      // 口径仍是「无歧义才修」：`,` 后面只可能是另一个 `,`（多余）或正常值，两种都有唯一解。
      if (chars[j]! === ',') {
        continue;
      }
    }

    result += ch;
  }

  return result;
}

/**
 * 补齐未闭合的容器（`{"a": 1` → `{"a": 1}`）。
 *
 * 只补「扫描到的开括号」对应的闭合符，不碰内容；字符串内的括号被 inString 挡住。
 */
export function fixMissingBraces(input: string): string {
  let result = input;
  const braceStack: string[] = [];
  let inString = false;
  let stringChar = '';
  let escapeNext = false;

  for (const ch of input) {
    if (escapeNext) {
      escapeNext = false;
      continue;
    }

    if (ch === '\\' && inString) {
      escapeNext = true;
      continue;
    }

    if ((ch === '"' || ch === "'") && !escapeNext) {
      if (!inString) {
        inString = true;
        stringChar = ch;
      } else if (ch === stringChar) {
        inString = false;
        stringChar = '';
      }
      continue;
    }

    if (!inString) {
      if (ch === '{' || ch === '[') {
        braceStack.push(ch === '{' ? '}' : ']');
      } else if (ch === '}' || ch === ']') {
        if (braceStack.length > 0 && braceStack[braceStack.length - 1] === ch) {
          braceStack.pop();
        }
      }
    }
  }

  while (braceStack.length > 0) {
    result += braceStack.pop();
  }

  return result;
}

/**
 * 截断修复：把「上游掐断的 JSON」收到最后一个**已完整出现的值**上，再补齐未闭合的容器。
 *
 * 只做两件事，都不发明内容：
 *   1. 丢掉尾部那半截成员（字符串被截断、键名被截断、值只写了一半）；
 *   2. 按扫描时记下的容器栈补上 `}` / `]`。
 *
 * 保守边界（刻意为之，均有反面用例）：
 *   · 一个完整值都没出现过（`{"a":`、`{"a": "x`）→ 返回 null，交回失败分支。
 *     把半截字符串直接闭合会**伪造内容**：fs.write 的 `content` 被截断时，
 *     宁可让调用方看到「JSON 坏了」，也不要静默写下半份文件。
 *   · 结构已闭合、只是后面多出字符（`{"a": 1}}`）→ 返回 null。
 *     「多余闭合括号」与「尾随散文」在语义上不可区分，属有歧义损坏，不修。
 *   · 数字/字面量截断（`tru`、`12.`）先按「已写完」交给 JSON.parse 判定，不额外猜。
 */
export function repairTruncatedTail(input: string): string | null {
  /** 待补的闭合符，按「开容器的顺序」入栈；补的时候反向。 */
  const closers: string[] = [];
  let inString = false;
  let escapeNext = false;
  let inToken = false;
  let lastCompleteValueEnd = -1;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!;

    if (inString) {
      if (escapeNext) {
        escapeNext = false;
        continue;
      }
      if (ch === '\\') {
        escapeNext = true;
        continue;
      }
      if (ch === '"') {
        inString = false;
        // 结束引号后面跟 `:` 的字符串是 **key**，不是值：key 写完不代表成员写完。
        let j = i + 1;
        while (j < input.length && /\s/.test(input[j]!)) j += 1;
        if (input[j] !== ':') lastCompleteValueEnd = i + 1;
      }
      continue;
    }

    if (inToken) {
      // 数字/字面量只有撞上分隔符才算结束；`12.` 的后半截交给 parse 判定。
      if (!/[,\]}\s]/.test(ch)) continue;
      lastCompleteValueEnd = i;
      inToken = false;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      closers.push('}');
      continue;
    }
    if (ch === '[') {
      closers.push(']');
      continue;
    }
    if (ch === '}' || ch === ']') {
      if (closers.length > 0 && closers[closers.length - 1] === ch) {
        closers.pop();
        // 容器闭合本身也是一个完整的值（截断点落在 `]` / `}` 之后时）。
        lastCompleteValueEnd = i + 1;
      }
      continue;
    }
    if (/[0-9a-zA-Z]/.test(ch) || ch === '-' || ch === '+' || ch === '.') {
      inToken = true;
    }
  }

  // 截断在数字/字面量中间：按「已写完」算，长度不变、内容不增。
  if (!inString && inToken) lastCompleteValueEnd = input.length;

  // 结构已闭合 → 不是截断，不归这里管。
  if (closers.length === 0) return null;
  // 没有任何完整值 → 不伪造内容。
  if (lastCompleteValueEnd < 0) return null;

  const head = input.slice(0, lastCompleteValueEnd).replace(/[\s,]+$/, '');
  const tail = [...closers].reverse().join('');
  return `${head}${tail}`;
}

/*
 * ── 测试运行备注（NEW18 / 结构级 pass）───────────────────────────────────────
 * 测试目的：三个函数各自钉一类「结构残骸」，且互不越界 ——
 *   尾随/连续逗号只删分隔符；补括号只补开容器；截断只收「最后一个完整值」。
 *   反例同样是判据的一部分（`{"a": 1}}`、`{"a":` 必须不被修）。
 * 运行方式（本模块无相对 import，裸 node 可直跑）：
 *   node --experimental-strip-types --input-type=module -e "import('./server/src/utils/json-repair-structure.ts').then(m=>{for(const s of ['{\"a\": 1,}','{\"a\": [1,2']) console.log(JSON.stringify(s),'=>',JSON.stringify(m.fixTrailingCommas(m.fixMissingBraces(s))));console.log('trunc =>',m.repairTruncatedTail('{\"a\":1,\"b\":\"x'));})"
 * 预期结果（已实跑）：
 *   `{"a": 1,}`   → `{"a": 1}`
 *   `{"a": [1,2`  → `{"a": [1,2]}`
 *   `{"a":1,"b":"x` → `{"a":1}`（半截成员被丢掉，不闭合字符串）
 * 端到端闸：`cd server && npx vitest run tests/self-upgrade/json-repair-truncated-trailing-comma.test.ts tests/self-upgrade/fs-write-json-escape-recovery.test.ts`
 *   预期 4/4 与 18/18（本轮实跑）。行数：本文件须 ≤300（`cd server && node ../scripts/check-file-size.mjs`）。
 */