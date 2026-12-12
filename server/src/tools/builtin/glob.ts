/** Shared glob matcher used by fs.read, code.search, and fs.glob. */

/**
 * Convert a glob pattern to a RegExp.
 * - `*` matches any characters except path separators
 * - `**` matches any characters including path separators (any depth)
 * - `**\/` matches zero or more directories (RFC 9535 semantics)
 * - `?` matches exactly one character except path separators
 * - All other regex metacharacters are escaped
 *
 * 逐字符扫描而不是 replace 链 + 占位符：占位符会与用户 pattern 里的同名字面量
 * 冲突（`::DOUBLE_STAR::` 会被替换成 `.*`，把字面量变成通配符）。
 */
export function globToRegExp(glob: string): RegExp {
  let out = '^';
  for (let i = 0; i < glob.length; i += 1) {
    const ch = glob.charAt(i);
    if (ch === '*') {
      if (glob[i + 1] === '*') {
        i += 1;
        if (glob[i + 1] === '/') {
          i += 1;
          out += '(?:.*/)?';
        } else {
          out += '.*';
        }
      } else {
        out += '[^/\\\\]*';
      }
    } else if (ch === '?') {
      out += '[^/\\\\]';
    } else if (/[.+^${}()|[\]\\]/.test(ch)) {
      out += `\\${ch}`;
    } else {
      out += ch;
    }
  }
  return new RegExp(`${out}$`);
}

/* ── 语法支持面闸（F-10：把「静默假阴性」变成「显式拒绝」）────────────────────
 *
 * 背景：本匹配器只认 `*` / `**` / `?`，其余正则元字符一律**转义成字面量**。
 * 于是 `[d-l]*` 会被编译成 `\[d-l\][^/\\]*` —— 一个必然匹配不到的表达式，
 * 而调用方（fs.glob / fs.read 的 glob / code.search 的 glob）拿到的是
 * `ok: true` + 「命中 0 个」。在证据链上，「0 命中」的语义是**不存在**，
 * 于是「你的语法我不认识」被读成了「这里确实没有」。
 *
 * 为什么不在 globToRegExp 里直接抛：它是**共享**匹配器，直接抛会改变
 * 「文件名本身含方括号」的既有可用行为（`a[1].txt` 目前可被字面量命中），
 * 那是 D2 级语义变更。所以把「拒绝」放在**工具入口**，匹配器保持原样。
 */

/** 语法支持面判定结果。`ok:false` 表示该模式会被静默当字面量，应当拒绝。 */
export type GlobSupportVerdict = { ok: true } | { ok: false; reason: string; hint: string };

const HINT_BASE =
  '本匹配器只支持 *（不跨分隔符）、**（任意深度）、?（单字符）；按内容筛选请改用 code.search，按名字枚举请改用 fs.list 后自行过滤';

/**
 * 判定一个 glob 模式是否落在支持面内（纯函数，不碰 fs，可直接单测）。
 *
 * 拒绝的三类：
 *  1. 与通配符共存的字符类 `[...]` —— 最典型的误用（`[d-l]*`、`src/[ab]/*.ts`）；
 *  2. 花括号枚举 `{a,b}` —— POSIX/brace 扩展，本仓库未实现；
 *  3. 空模式 —— 无意义匹配。
 *
 * 放行的情形：纯字面量（不含 `*`/`?`）即使含方括号也放行 ——
 * 那是「我要找这个名字就叫 a[1].txt」的合法表达，字面量匹配正是当前语义。
 */
export function checkGlobPatternSupport(glob: string): GlobSupportVerdict {
  if (glob.length === 0) {
    return { ok: false, reason: 'glob 模式为空', hint: '最少传一个字符，例如 * 或 **/*.ts' };
  }

  const hasWildcard = glob.includes('*') || glob.includes('?');
  const bracketAt = glob.indexOf('[');

  if (bracketAt !== -1 && hasWildcard) {
    const closed = glob.indexOf(']', bracketAt + 1) !== -1;
    return {
      ok: false,
      reason: closed
        ? `不支持字符类 [...]（第 ${bracketAt + 1} 个字符）：它会被当成字面量，结果恒为「命中 0 个」，而不是报语法错误`
        : `字符类 [...] 未闭合（第 ${bracketAt + 1} 个字符）：它会被当成字面量，结果恒为「命中 0 个」`,
      hint: '把 [abc] 展开成多次调用（各传一个具体名字），或退化成 * 前缀匹配；确需按内容筛选请用 code.search',
    };
  }

  const braceAt = glob.indexOf('{');
  if (braceAt !== -1 && glob.indexOf('}', braceAt + 1) !== -1) {
    return {
      ok: false,
      reason: `不支持花括号枚举 {...}（第 ${braceAt + 1} 个字符）：它会被当成字面量，结果恒为「命中 0 个」`,
      hint: `拆成多次调用，例如 *.ts 与 *.tsx 各查一次。${HINT_BASE}`,
    };
  }

  return { ok: true };
}

/*
 * ── 测试运行备注（目的 / 运行方式 / 预期结果）────────────────────────────────
 * 1. 测试目的：钉住「不支持的模式必须被**拒绝**，而不是返回 0 命中」这条反向断言，
 *    并确认支持面内的模式（* / ** / ? / 纯字面量）不被误杀。
 * 2. 运行方式（仓库根）：
 *      cd server && node --experimental-strip-types --input-type=module \
 *        -e "const m = await import('./src/tools/builtin/glob.ts'); \
 *            for (const p of ['[d-l]*','{a,b}.ts','','*.ts','a[1].txt','**' + '/*.ts']) \
 *            console.log(p, JSON.stringify(m.checkGlobPatternSupport(p)));"
 *    回归面（既有判据，必须同时绿）：
 *      test.run(file="tests/self-upgrade/fs-glob.test.ts", root="server")
 * 3. 预期结果：
 *    - `[d-l]*` → ok:false（字符类被拒绝），`{a,b}.ts` → ok:false，`''` → ok:false；
 *    - `*.ts`、`**` 加 `/*.ts`、`a[1].txt` → ok:true（后者是纯字面量，按名匹配）；
 *    - 回归面 `tests/self-upgrade/fs-glob.test.ts` **28/28 全绿**（本轮实跑 vitest 5.1.2，见 RSI-REVIEW-LOG-NEW7.md 阶段 5）；
 */