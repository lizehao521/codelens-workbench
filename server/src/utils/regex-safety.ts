/**
 * 正则输入闸（ReDoS 前置拦截）。
 *
 * 为什么需要它：`code.search` 的 `regex:true` 把**模型/用户给的字符串**直接塞进
 * `new RegExp()`，然后**同步**逐行 `.test()`。Node 是单线程，一条灾难性回溯
 * （`(a+)+$` 对 `aaaa…!`）会让整个进程停摆 —— SSE 心跳、健康探针、其它会话一起卡死。
 * 执行器 30s 超时救不了它：事件循环本身被占满，超时回调排不上。
 *
 * 判定策略（保守、可解释，宁可少放行）：
 *   1. 模式长度上限（超长模式本身不可审查）；
 *   2. 嵌套**无界**量词：`(x+)+`、`(x*)*`、`(x+){2,}`、`((x+)+)+` —— 指数回溯的充分形状；
 *   3. 前缀重叠分支（`(a|aa)+`、`(foo|foobar){2,}`）在**无界重复上下文**中被拒：
 *      NEW17 实测「`(a|aa)+$` → ok:true」曾把这类形状放行，而原先写下的兜底理由
 *      （「由 `code.search` 的 `maxResults` 与扫描体量兜底」）不成立 —— 回溯发生在
 *      **单行内部**，在拿到第一个命中之前 `maxResults` 根本不生效；互不为前缀的分支
 *      （`^(a|b)+$`）仍放行，避免误杀。
 *
 * 纯函数、无 IO、无依赖，可直接单测。
 */

/** 模式长度上限：正常检索模式远低于此，超出基本可判为「不是给人看的所在」。 */
import { hasAmbiguousAlternation, isUnboundedBraceQuantifier } from "./regex-alternation.js";

export const MAX_REGEX_PATTERN_LENGTH = 200;

export type RegexGateVerdict = { ok: true } | { ok: false; reason: string };

interface GroupFrame {
  /** 组体内是否出现「无界」量词（`*` `+` `{n,}`）。 */
  hasUnboundedQuantifier: boolean;
}

/**
 * 是否存在「组 → 组内无界量词 → 组外再量词」的嵌套。
 *
 * 扫描时显式跳过转义与字符类（`[\s*+]` 里的量词不是量词），
 * 并在组闭合时把「本组是否被量词修饰」上抛给父组，从而覆盖 `((a+)+)+`。
 */
export function hasNestedUnboundedQuantifier(pattern: string): boolean {
  const stack: GroupFrame[] = [];
  let escaped = false;
  let inClass = false;

  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]!;

    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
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
      stack.push({ hasUnboundedQuantifier: false });
      continue;
    }
    if (ch === ')') {
      const frame = stack.pop();
      if (!frame) continue;
      const next = pattern[i + 1];
      // 组闭合后紧跟的量词：`*`/`+`/`{n,}` 才是无界；`?` 只是可选，不会指数爆炸。
      let groupIsUnbounded = next === '*' || next === '+';
      if (next === '{') {
        const brace = isUnboundedBraceQuantifier(pattern, i + 1);
        groupIsUnbounded = brace.unbounded;
        // 未闭合的 `{` 返回 endIndex === openIndex：不前进，与下面 `{` 分支同一守卫。
        if (brace.endIndex > i + 1) i = brace.endIndex;
      }
      if (frame.hasUnboundedQuantifier && groupIsUnbounded) return true;
      // N14-1：「包装组」也必须把组内的无界量词上抛。
      // `((a+))*` 的内层组没有被任何量词修饰，若只在 groupIsUnbounded 时上抛，
      // 外层 `*` 读到的是「本组无界量词 = 假」——一条真正的指数回溯正则被放行。
      // 口径取舍（保守，与文件头「宁可少放行」一致）：组内只要存在无界量词就上抛，
      // 宁可误拒 `(?:x(a+))*` 这类「由必选字面量打头」的形状，也不放过 `((a+))*`。
      const propagatesUnbounded = frame.hasUnboundedQuantifier || groupIsUnbounded;
      if (propagatesUnbounded && stack.length > 0) stack[stack.length - 1]!.hasUnboundedQuantifier = true;
      continue;
    }
    if (ch === '*' || ch === '+') {
      if (stack.length > 0) stack[stack.length - 1]!.hasUnboundedQuantifier = true;
      continue;
    }
    if (ch === '{') {
      const brace = isUnboundedBraceQuantifier(pattern, i);
      if (brace.endIndex > i) i = brace.endIndex;
      if (brace.unbounded && stack.length > 0) stack[stack.length - 1]!.hasUnboundedQuantifier = true;
      continue;
    }
  }
  return false;
}

/** 供工具层调用：先在**字符串**上判定，再 `new RegExp`，顺序不能反。 */
export function checkRegexPattern(pattern: string): RegexGateVerdict {
  if (pattern.length === 0) {
    return { ok: false, reason: '正则模式为空' };
  }
  if (pattern.length > MAX_REGEX_PATTERN_LENGTH) {
    return {
      ok: false,
      reason: `正则模式长度 ${pattern.length} 超过上限 ${MAX_REGEX_PATTERN_LENGTH}；请缩短模式，或改用字面量检索`,
    };
  }
  

if (hasNestedUnboundedQuantifier(pattern)) {
    return {
      ok: false,
      reason:
        '正则含嵌套无界量词（形如 (a+)+ / (a*)* / (a+){2,}），存在指数回溯风险，会阻塞服务端进程；请改写为等价的非嵌套写法',
    };
  }
  if (hasAmbiguousAlternation(pattern)) {
    return {
      ok: false,
      reason:
        '正则含重叠分支（形如 (a|aa)+ / (foo|foobar){2,}）：分支之间互相为前缀，再叠无界重复即指数回溯；请改写成互不为前缀的分支（(a|aa)+ → a+）',
    };
  }
  return { ok: true };
}

/*
 * ── 测试运行备注 ────────────────────────────────────────────────────────────
 * 测试目的：把「灾难性回溯形状」变成**可在 RegExp 构造之前拒绝**的判定，
 *           并确认没有误杀仓库真实用到的模式（`[\s#>*\-\d.、~]*` 这类字符类里的 `*`）。
 * 运行方式（仓库根，Node ≥22.6 直跑 TS，无需 tsx）：
 *   cd server && node --experimental-strip-types --input-type=module -e "import('./src/utils/regex-safety.ts').then(m=>{for (const p of ['(a+)+$','^(a|b)+$','[\\\\s#>*\\\\-]+','(ab){2,5}+','(a{2})+','.*']) console.log(p, JSON.stringify(m.checkRegexPattern(p)));})"
 * 预期结果：
 *   - `(a+)+$`          → ok:false（嵌套无界量词）
 *   - `^(a|b)+$`        → ok:true （重叠分支不在此闸范围内，见文件头说明）
 *   - `[\s#>*\-]+`      → ok:true （字符类里的 `*` 不是量词）
 *   - `(ab){2,5}+`      → ok:true （`{2,5}` 有界；尾随 `+` 只作用于整个有界组）
 *   - `(a{2})+`         → ok:true （定长重复，非指数）
 *   - `.*`              → ok:true
 * 闭环验证（确认真危险，而不是纸上规则）：
 *   node -e "const r=/(a+)+$/;const s='a'.repeat(28)+'!';const t=Date.now();r.test(s);console.log(Date.now()-t)"
 *   在开发机上这条会耗时数秒到数十秒——这正是本闸要挡在 RegExp 构造之前的形状。
 *//*
 * ── 测试运行备注（NEW14 增补：包装组漏检 N14-1 / 花括号守卫 N14-4）────────────
 * 测试目的：钉住「**多一层括号不能改变判定**」这条不变式：
 *   - 必须拒：`((a+))*`（NEW14 前的假通过形状）、`((a+)?)*`、`(((a+)))*`、`(a+)+$`、
 *            `((a{1,5})+)+`、`(?:a+)+`、`(a+){2,}`
 *   - 必须放：`^(a|b)+$`、`[\s#>*\-]+`、`(ab){2,5}+`、`(a{2})+`、`.*`、`(a+)(x)*`
 *            （重叠分支 / 字符类里的 `*` / 有界组 —— 都不在本闸的度量口径内）
 * 运行方式（仓库根，Node ≥22.6 直跑 TS，无需 tsx）：
 *   cd server && node --experimental-strip-types --input-type=module -e "import('./src/utils/regex-safety.ts').then(m=>{for (const p of ['((a+))*','((a+)?)*','(((a+)))*','(?:x(a+))*','(a+)(x)*','^(a|b)+$']) console.log(p, JSON.stringify(m.checkRegexPattern(p)));})"
 * 预期结果（NEW14 实测口径）：前 4 例 ok:false，后 2 例 ok:true。
 *   其中 `(?:x(a+))*` 是**有意的保守误拒**（必选字面量打头的重复组其实不炸）；
 *   这是拿「少量可用性」换「不漏放指数回溯」的显式取舍，不要当成缺陷修回去。
 * 回归信号（改坏必须转红）：
 *   1. 把上抛条件退回 `if (groupIsUnbounded) …` → `((a+))*` 变 ok:true，红；
 *   2. 把 `if (brace.endIndex > i + 1)` 退回无条件 `i = brace.endIndex` → 未闭合 `{`
 *      场景的守卫消失（当前无外部可见后果，靠人工 review 守）。
 * 闭环验证（确认真危险，而不是纸上规则）：
 *   node -e "const r=/((a+))*$/;for(const n of [16,18,20,22]){const s='a'.repeat(n)+'!';const t=Date.now();r.test(s);console.log(n,Date.now()-t+'ms')}"
 *   NEW14 实测：16→13.58ms、18→7.73ms、20→35.30ms、22→120.78ms（每 +2 字符约 ×3.5）。
 */
/**
 * 把任意字符串转成「只匹配它自身」的正则源。
 *
 * 存在的理由（NEW17 / 审查项 1.3）：`anchor.repository.ts` 曾把用户检索词直接塞进
 * `new RegExp(term)` —— 词里带 `(` 会让整个请求抛 `SyntaxError`，带 `(a|aa)+` 则是
 * ReDoS 注入点。**用户词只能当字面量**，所以给出这个共享工具，避免各处各自手写转义。
 */
export function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/*
 * ── 测试运行备注（NEW17 / 审查项 1.1：重叠分支 ReDoS）────────────────────────────
 * 测试目的：
 *   1. `(a|aa)+$`、`(foo|foobar)+`、`(a|a)+`、`(a*|a)+` 必须 ok:false（新增闸生效）；
 *   2. `^(a|b)+$`、`^(?:cat|cow)+$` 必须 ok:true（互不为前缀，不许误杀）；
 *   3. 既有嵌套闸不许回退：`(a+)+$`、`^(a*)*$` 仍 ok:false。
 * 运行方式（NEW18 拆分后修正：本文件现在带 `.js` 相对 import，裸 `node --experimental-strip-types`
 *   直接加载会报 ERR_MODULE_NOT_FOUND —— 已实跑确认。拆开后分两条路）：
 *   ① 交替闸单点（`regex-alternation.ts` 无 import，可裸跑）：
 *      node --experimental-strip-types --input-type=module -e "import('./server/src/utils/regex-alternation.ts').then(m=>{for(const p of ['(a|aa)+','^(a|b)+'])console.log(p,m.hasAmbiguousAlternation(p));})"
 *      预期：`(a|aa)+ true` / `^(a|b)+ false`（本轮实跑即此）。
 *   ② 整闸 `checkRegexPattern`：走构建产物 `dist/utils/regex-safety.js`（`dist/` 已被 .gitignore 忽略），
 *      或按下面 G4 缺口把它写成 vitest 判据。
 * 预期结果（NEW17 实测；本轮以 ① + 全模块复算复核，8 例全对）：前 4 例 ok:false，中间 2 例 ok:true，后 2 例 ok:false。
 * 已知缺口（NEW18 / G4）：**本模块此前没有任何 vitest 判据** —— 全库检索 `checkRegexPattern` /
 *   `hasAmbiguousAlternation` 在 tests/ 下 0 命中。这条 ReDoS 闸的唯一验证面曾是上面这段手工命令。
 *   轮 11 已补 `server/tests/regex-safety-gate.test.ts`（含变异探针：关掉交替分支 → 7 条转红）。
 * 回归信号（改坏必须转红）：
 *   1. 把 `hasPrefixOverlappingAlternatives` 的分支清洗去掉 → `(a*|a)+` 变 ok:true，红；
 *   2. 把「无界上下文」改成「无条件」检查 → `^(a|b)+$` 变 ok:false，红（误杀）。
 */