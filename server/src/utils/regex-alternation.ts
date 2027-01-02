/**
 * 正则安全性闸的**交替歧义**面：(a|aa)+、(a*|a)+ 这类「同一组内的分支互为前缀」。
 *
 * 独立成模块的理由有两条：
 *   1. 它和「嵌套量词」闸各判一类风险，混在一个文件里时任何一侧的改动都要重读另一侧；
 *   2. regex-safety.ts 已到 334 行，check:file-size 对新文件的硬上限是 300 行。
 *
 * isUnboundedBraceQuantifier 一并搬来（collectGroups 要判 {n,}），
 * 这样依赖方向是「regex-safety → 本模块」单向，不产生循环 import。
 */

/** 解析 `{…}` 是否为无界量词：`{2,}` / `{,3}` 算，`{2}` / `{2,9}` 不算。 */
export function isUnboundedBraceQuantifier(pattern: string, openIndex: number): { unbounded: boolean; endIndex: number } {
  const close = pattern.indexOf('}', openIndex + 1);
  if (close === -1) return { unbounded: false, endIndex: openIndex }; // 未闭合：交给 RegExp 语法报错
  const body = pattern.slice(openIndex + 1, close);
  return { unbounded: !/^\d*,\d*$/.test(body) ? false : !/^\d*,\d+$/.test(body), endIndex: close };
}

interface GroupInfo {
  /** `(` 的下标。 */
  open: number;
  /** 匹配 `)` 的下标；未闭合为 -1。 */
  close: number;
  /** 父组在数组里的下标；顶层为 -1。 */
  parent: number;
  /** 本组闭合后是否紧跟无界量词（`*` / `+` / `{n,}`）。 */
  unbounded: boolean;
}

/** 扫描出所有组的（开、闭、父、自身是否被无界量词修饰）。转义与字符类里的括号不算组。 */
function collectGroups(pattern: string): GroupInfo[] {
  const groups: GroupInfo[] = [];
  const stack: number[] = [];
  let inClass = false;

  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]!;
    if (ch === '\\') {
      i += 1; // 跳过被转义的下一个字符（含 `\(`、`\[`）
      continue;
    }
    if (inClass) {
      if (ch === ']') inClass = false;
      continue;
    }
    if (ch === '[') {
      inClass = true;
      continue;
    }
    if (ch === '(') {
      groups.push({ open: i, close: -1, parent: stack.length > 0 ? stack[stack.length - 1]! : -1, unbounded: false });
      stack.push(groups.length - 1);
      continue;
    }
    if (ch === ')') {
      const idx = stack.pop();
      if (idx === undefined) continue; // 多余的 `)`：交给 RegExp 语法报错
      const group = groups[idx]!;
      group.close = i;
      // 量词必须**紧邻**组才生效（JS 正则里空白是普通字符）。旧实现跳过空格，
      // 把 `(a|aa) +` 当成「组 + 无界重复」误拒（该模式其实只量化空格，安全），
      // 也与 hasNestedUnboundedQuantifier 的「不跳空格」口径分叉。
      const quantifier = pattern[i + 1];
      group.unbounded =
        quantifier === '*' || quantifier === '+' || (quantifier === '{' && isUnboundedBraceQuantifier(pattern, i + 1).unbounded);
    }
  }

  return groups;
}

/** 按顶层 `|` 切分支（组内嵌套的 `|`、字符类里的 `|` 不切）。 */
function splitTopLevelAlternatives(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inClass = false;
  let current = '';

  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (ch === '\\') {
      current += ch + (body[i + 1] ?? '');
      i += 1;
      continue;
    }
    if (inClass) {
      if (ch === ']') inClass = false;
      current += ch;
      continue;
    }
    if (ch === '[') {
      inClass = true;
      current += ch;
      continue;
    }
    if (ch === '(') depth += 1;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === '|' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

/** 去掉分支尾部的**无界**量词：`a*` / `a+` / `a?` / `a{2,}` / `a{,3}` → `a`（重叠关系与无界量词无关）。
 *  有界 `{n}` / `{n,m}` 不剥——它们是分支的确定长度部分，剥掉会凭空造出前缀关系而误拒。 */
function stripTrailingQuantifier(alternative: string): string {
  if (alternative.endsWith(']')) return alternative; // 结尾是字符类，最后一个字符不是量词
  return alternative.replace(/(?:[*+?]|\{\d*,\}|\{,\d*\})$/, '');
}

/** 组内是否出现「互为前缀」的两个分支（`(a|aa)`、`(foo|foobar)`、`(a*|a)`）。 */
function hasPrefixOverlappingAlternatives(body: string): boolean {
  const normalized = body.startsWith('?:') ? body.slice(2) : body;
  const branches = splitTopLevelAlternatives(normalized).map(stripTrailingQuantifier);
  if (branches.length < 2) return false;

  for (let i = 0; i < branches.length; i++) {
    for (let j = i + 1; j < branches.length; j++) {
      const left = branches[i]!;
      const right = branches[j]!;
      if (left === right) return true;
      if (left.length === 0 || right.length === 0) return true; // `(a|)+`：空分支同样重叠
      if (left.startsWith(right) || right.startsWith(left)) return true;
    }
  }
  return false;
}

/**
 * 是否存在「前缀重叠分支 + 无界重复」的指数回溯形状（`(a|aa)+`、`(foo|foobar){2,}`）？
 *
 * 与 `hasNestedUnboundedQuantifier` 互补：那个闸看「组套组」，这个闸看「同组分支互相前缀」。
 * 两者都必须满足「处于无界重复上下文」才拒 —— `^(a|b)+$` 这类互斥分支照常放行。
 */
export function hasAmbiguousAlternation(pattern: string): boolean {
  const groups = collectGroups(pattern);
  if (groups.length === 0) return false;

  // 组按 `(` 出现顺序入数组，父组的 open 必小于子组，故一次正向遍历即可继承「无界上下文」。
  const inherited = new Map<number, boolean>();
  for (let idx = 0; idx < groups.length; idx++) {
    const group = groups[idx]!;
    if (group.close < 0) continue;
    const parentUnbounded = group.parent >= 0 ? (inherited.get(group.parent) ?? false) : false;
    const unboundedContext = group.unbounded || parentUnbounded;
    inherited.set(idx, unboundedContext);
    if (!unboundedContext) continue;
    if (hasPrefixOverlappingAlternatives(pattern.slice(group.open + 1, group.close))) return true;
  }
  return false;
}

/*
 * ── 测试运行备注（NEW18 / 交替歧义闸）──────────────────────────────────────
 * 测试目的：
 *   1. `(a|aa)+`、`(foo|foobar)+`、`(a|a)+` 必须判 true（分支互为前缀 + 无界重复）；
 *   2. `^(a|b)+`、`^(?:cat|cow)+` 必须判 false（互不为前缀，不许误杀）；
 *   3. `{n,}` 形态的无界量词也要被抓到（`isUnboundedBraceQuantifier` 一并搬入本模块）。
 * 运行方式（本模块无相对 import，裸 node 可直跑）：
 *   node --experimental-strip-types --input-type=module -e "import('./server/src/utils/regex-alternation.ts').then(m=>{for(const p of ['(a|aa)+','^(a|b)+'])console.log(p,m.hasAmbiguousAlternation(p));})"
 * 预期结果（本轮实跑）：`(a|aa)+ true` / `^(a|b)+ false`。
 * 回归信号（改坏必须转红）：把 `hasPrefixOverlappingAlternatives` 的分支清洗去掉 → `(a*|a)+` 判 false。
 * 已知缺口（NEW18 / G4）：此前整条闸 `checkRegexPattern` **没有 vitest 判据**；
 *   轮 11 已补 `server/tests/regex-safety-gate.test.ts`（必拒/必放/长度/两闸互补/工具端到端）。
 */
