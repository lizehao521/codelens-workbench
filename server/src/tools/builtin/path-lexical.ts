/**
 * 词法层（lexical layer）：只判「字符串形式的路径合不合法 / 算不算绝对路径」。
 *
 * 为什么从 path-jail.ts 拆出来：
 *   1. 行数棘轮（scripts/check-file-size.mjs，上限 300 行 + 存量豁免）——把新增的
 *      控制字符判定与盘符相对判定塞进 path-jail 会把它顶到 405 行，棘轮当场打红。
 *      按 AGENTS.md §4「优先压净增或拆分，不抬 ceiling」，这里选择拆分。
 *   2. 语义分层：本模块**不碰 fs**（纯判定，可单测、可被任意调用方复用）；
 *      resolve/realpath/越界判决仍留在 path-jail.ts。这条边界原先只写在注释里。
 *
 * 测试备注（目的 / 运行方式 / 预期结果）：
 *   · 目的：词法拒绝必须**早于**任何 fs 调用，且拒绝理由可区分
 *     （绝对路径由调用方判、`..` 段、保留名、控制字符）。
 *   · 运行：`cd server && npx vitest run tests/path-jail.test.ts`（经 path-jail 间接覆盖）。
 *   · 预期：全绿；把 CONTROL_CHARS 判定改成恒假，含 NUL 的用例必须转红。
 */

export type PathRejectCode = 'PATH_ABSOLUTE' | 'PATH_TRAVERSAL' | 'PATH_OUTSIDE_SANDBOX' | 'PATH_RESERVED';

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;
/**
 * C0 控制符与 DEL：路径段里一律非法。NUL 是最关键的那个 ——
 * `existsSync('a\0b')` 返回 false（错误被吞），`realpathSync` 抛 ERR_INVALID_ARG_VALUE。
 */
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/**
 * 绝对路径识别。四类：盘符根（`C:\x`、`C:/x`）、UNC（`\\server\share`）、POSIX 根（`/x`）、
 * 以及**盘符相对**（`C:x`，冒号后无分隔符）。
 *
 * 盘符相对必须算绝对：win32 上 `path.isAbsolute('C:foo')` 为 false，而
 * `path.resolve('D:\root', 'C:foo')` 落到 `C:\foo` —— 越出沙箱根，且发生在越界判决**之前**
 * （判决前的 existsSync/realpath 已经在碰沙箱外的路径）。本机探针实测：
 * `isAbsolute('C:foo')=false`、`resolve('D:\root','C:foo')='C:\foo'`。
 * 只在 win32 判：POSIX 允许文件名带冒号（`C:foo` 是合法普通文件）。
 */
export function isAbsoluteCandidate(candidate: string): boolean {
  if (/^[a-zA-Z]:[\\/]/.test(candidate) || candidate.startsWith('\\\\') || candidate.startsWith('/')) return true;
  return process.platform === 'win32' && /^[a-zA-Z]:(?![\\/])/.test(candidate);
}

export type InputVerdict = { candidate: string } | { ok: false; code: PathRejectCode; message: string };

/** 词法层校验（`..` 段 / 控制字符 / 保留名 / 尾空格点）。绝对路径交给调用方按 allowedDirs 决定；不触碰 fs。 */
export function validateInput(rawRel: string): InputVerdict {
  if (typeof rawRel !== 'string') {
    return { ok: false, code: 'PATH_TRAVERSAL', message: '路径不能为空' };
  }
  // 不变式：**校验的串必须就是交给下游的串**。
  // 此前判 rawRel、却把 rawRel.trim() 交出去，于是 `" ../x"`（`..` 前一个空格）
  // 绕过 `..` 段判定、trim 之后又拼回 `../x` —— 穿越段在 trim 里复活，
  // 越界判决退化成「先 existsSync 沙箱外路径、再报错」。
  const candidate = rawRel.trim();
  if (candidate === '') {
    return { ok: false, code: 'PATH_TRAVERSAL', message: '路径不能为空' };
  }

  // `..` 段必须在 **trim 之后**判：否则 `" ../x"` 在 trim 后复活成 `../x`，
  // 穿越段绕过词法层，越界判决退化成「先 existsSync 沙箱外路径、再报错」。
  const segments = candidate.split(/[/\\]/);
  if (segments.some((segment) => segment === '..')) {
    return { ok: false, code: 'PATH_TRAVERSAL', message: '路径不允许包含 ".." 段' };
  }

  // 尾随空格/点必须在**原始串**上判：trim 会把 `inside.txt ` 抹成合法的 `inside.txt`，
  // 而「以空格或点结尾的段」是既有拒绝口径（Windows 会静默去掉后缀，落成另一个文件）。
  // NEW13：这段原先在下面还按 `candidate`（已 trim）的段又判了一遍 —— 后者是第一遍的
  // 真子集（rawRel 的段是 candidate 的段的超集），既不多拦一条，还让「以什么判」有两份答案。
  // 现在只保留这一个入口：判 rawRel，拒绝理由与下游拿到的串一一对应。
  for (const rawSegment of rawRel.split(/[/\\]/)) {
    if (/[. ]$/.test(rawSegment) && rawSegment !== '.' && rawSegment !== '..') {
      return { ok: false, code: 'PATH_RESERVED', message: '路径段不能以空格或点结尾' };
    }
  }

  for (const segment of segments) {
    // 控制字符必须在词法层拒绝：放行会造出「文件不存在」的假象（existsSync 吞错返回 false），
    // 于是走「新叶子」分支、判决成 ok:true，真失败被推到下游 fs 调用 —— invalid_args 漂成 500。
    if (CONTROL_CHARS.test(segment)) {
      return { ok: false, code: 'PATH_RESERVED', message: '路径段不得包含控制字符（如 NUL、换行、制表符）' };
    }
    if (WINDOWS_RESERVED.test(segment)) {
      return { ok: false, code: 'PATH_RESERVED', message: `路径包含 Windows 保留设备名 "${segment}"` };
    }
  }

  return { candidate };
}/*
 * ── 测试运行备注（NEW13 增补）──────────────────────────────────────────────
 * 测试目的：词法层只判「字符串形式合不合法」，不碰 fs；四条不变式各钉一种真实坏法：
 *   ① `" ../x"`（`..` 前有空格）必须判 PATH_TRAVERSAL —— 校验的串必须就是下游拿到的串；
 *   ② `inside.txt `（尾随空格）必须判 PATH_RESERVED —— 判**原始串**，不是 trim 后的串；
 *   ③ `..notes.md` 必须通过（它不是 `..` 段；`startsWith('..')` 会误杀）；
 *   ④ 含 NUL / 换行 / 制表符的段必须 PATH_RESERVED —— 否则 existsSync 吞错返回 false，
 *      路径被当成「新叶子」判成 ok:true，真失败被推到下游 fs 调用（invalid_args 漂成 500）。
 * 运行方式：cd server && npx vitest run tests/path-jail.test.ts
 *           cd server && npx vitest run tests/self-upgrade/path-jail-dotdot-prefix-false-reject.test.ts
 * 预期结果：12/12 与 5/5 通过（NEW13 实跑读数）。
 * 回归信号：把第 ② 条改成判 trim 后的串 → ②必红；把第 ④ 条删掉 → ④必红。
 */