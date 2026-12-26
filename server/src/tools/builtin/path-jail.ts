/**
 * Path jail (AC-07): every filesystem tool path funnels through here.
 * Order is fixed: reject absolute → reject `..` segments → resolve against the
 * sandbox root → realpath (existing) / realpath of the nearest existing ancestor
 * (writes) → the realpath result must stay inside the realpath of the root.
 * Symlink escapes die at the realpath step; Windows device names are rejected.
 *
 * AUDIT-036: the sync `realpathSync` blocked the event loop on every filesystem
 * call. The async variant (`resolveInSandboxAsync`) takes an injectable fs facade
 * so production uses node:fs/promises and tests can stub it to assert the async
 * path is actually taken.
 *
 * ── 本文件的测试备注（目的 / 运行方式 / 预期结果）───────────────
 * 1. 测试目的：钉住三件事 ——
 *    (a) 越界/逃逸必须在**词法与 realpath 判定**这一步失败，错误码只能是
 *        PATH_ABSOLUTE / PATH_TRAVERSAL / PATH_OUTSIDE_SANDBOX / PATH_RESERVED；
 *    (b) `allowedDirs` 只对绝对路径生效，相对路径永远按沙箱根解析（不得被「搬家」到授权目录）；
 *    (c) 控制字符（NUL 等）、Windows 保留名、尾随空格/点在词法层就被拒。
 * 2. 运行方式：`cd server && npx vitest run tests/path-jail.test.ts`
 *    （工具口径等价：test.run(file="tests/path-jail.test.ts", root="server")）。
 *    相关回归面：`tests/sandbox-attack.test.ts`（越界攻击）、
 *    `tests/self-upgrade/path-jail-dotdot-prefix-false-reject.test.ts`（`..notes.md` 不得被误杀）。
 * 3. 预期结果：三份全绿（本轮实跑 12/12、5/5、5/5），且 `tsc --noEmit` 0 错误。
 *    反向校验：把 CONTROL_CHARS 判定或 `absolute` 判定改成恒真/恒假，上述用例必须转红 ——
 *    红了才说明判据钉住的是行为，而不是注释。
 */

import { existsSync, realpathSync } from 'node:fs';
import { access, realpath } from 'node:fs/promises';
import path from 'node:path';
import { danglingLinkRejection, danglingLinkRejectionSync } from './dangling-link-guard.js';
import { hardlinkRejection, hardlinkRejectionSync } from './hardlink-guard.js';
import { isAbsoluteCandidate, validateInput, type PathRejectCode } from './path-lexical.js';

export type JailVerdict =
  | { ok: true; absolutePath: string; sandboxRelative: string }
  | { ok: false; code: PathRejectCode; message: string };

/* 绝对路径识别 / 控制字符判定 / 词法校验已拆到 path-lexical.ts（纯字符串判定，不碰 fs）。 */

/** 可注入的异步 fs 依赖（AUDIT-036）：便于用 stub 断言确实走了异步 realpath/exists。 */
export interface JailFs {
  realpath: (p: string) => Promise<string>;
  exists: (p: string) => Promise<boolean>;
}

const realFs: JailFs = {
  realpath: (p) => realpath(p),
  exists: async (p) => {
    try {
      await access(p);
      return true;
    } catch {
      return false;
    }
  },
};

/** 最终相对性校验：realTarget 必须仍在 root 内（只拒 '..' 整段 / 以 '..' 开头的段 / 绝对路径；startsWith('..') 会误杀 '..notes.md'）。 */
function computeVerdict(root: string, realTarget: string, forWrite: boolean): JailVerdict {
  const relative = path.relative(root, realTarget);
  if (relative === '..' || /^\.\.[/\\]/.test(relative) || path.isAbsolute(relative)) {
    return { ok: false, code: 'PATH_OUTSIDE_SANDBOX', message: '路径越出沙箱根目录' };
  }
  if (relative === '') {
    // The sandbox root itself: allowed for list, never for write targets.
    if (forWrite) {
      return { ok: false, code: 'PATH_OUTSIDE_SANDBOX', message: '不能把沙箱根本身作为写入目标' };
    }
    return { ok: true, absolutePath: root, sandboxRelative: '.' };
  }
  return { ok: true, absolutePath: realTarget, sandboxRelative: relative };
}

/** Realpath of the sandbox root, resolved once per call (root may be a symlink itself). */
function realSandboxRoot(sandboxRoot: string): string {
  const root = path.resolve(sandboxRoot);
  return existsSync(root) ? realpathSync(root) : root;
}

async function realSandboxRootAsync(sandboxRoot: string, fs: JailFs): Promise<string> {
  const root = path.resolve(sandboxRoot);
  return (await fs.exists(root)) ? fs.realpath(root) : root;
}

/** 同步解析（保留给同执行前的安全闸 security-gateway 与既有单测）。 */
export function resolveInSandbox(
  sandboxRoot: string,
  rel: string,
  forWrite = false,
  allowedDirs?: string[],
): JailVerdict {
  const input = validateInput(rel);
  if ('ok' in input) return input;
  const candidate = input.candidate;

  // 绝对路径：无 allowDirs 时仍按原行为硬拒（向后兼容，错误码不变）；有 allowDirs 时流入下方重试。
  // 盘符相对（`C:foo`）也算绝对，见 isAbsoluteCandidate 的注释：不这么判，它就会先被
  // path.resolve 落到盘符 cwd（沙箱外），再由越界判决拒绝 —— 顺序错了，期间已碰过沙箱外的路径。
  const absolute = isAbsoluteCandidate(candidate);
  if (absolute && (!allowedDirs || allowedDirs.length === 0)) {
    return { ok: false, code: 'PATH_ABSOLUTE', message: '只允许沙箱内的相对路径（或已在白名单中的绝对路径），拒绝绝对路径' };
  }

  const root = realSandboxRoot(sandboxRoot);
  const resolved = path.resolve(root, candidate);

  let realTarget: string;
  if (existsSync(resolved)) {
    try {
      realTarget = realpathSync(resolved);
    } catch {
      // 悬空软链：existsSync（跟随链接）在 Windows 上可能为 true，realpath 却 ENOENT。
      // 不能继续按「新叶子」处理，否则 writeFile 会跟随链接在沙箱外创建目标。
      return { ok: false, code: 'PATH_TRAVERSAL', message: '路径是悬空符号链接，无法解析真实目标' };
    }
  } else if (forWrite) {
    // 新叶子：校验最近一个存在的祖先，再把剩余段重新挂回去。
    // 这套循环原先在本文件里存了四份（同步/异步 × 主路径/allowDirs），收敛见文件末尾。
    realTarget = nearestExistingAncestorSync(resolved);
  } else {
    // Missing leaf on a read path: no realpath needed, lexical check still applies.
    realTarget = resolved;
  }

  const verdict = computeVerdict(root, realTarget, forWrite);
  if (verdict.ok) return (forWrite ? danglingLinkRejectionSync(resolved, root) : null) ?? hardlinkRejectionSync(realTarget) ?? verdict;
  // 沙箱根内失败：尝试已白名单的 allowDirs（每个都是已校验 + realpath 的绝对目录）。
  //
  // 只对**绝对**候选生效 —— 这是既有契约，`tests/tool-fs-path-hint.test.ts` 开头写着
  // 「`allowedDirs` 只对绝对路径生效；相对路径永远按沙箱根解析」。
  // 此前不区分绝对/相对：相对候选一旦在沙箱根被判红（已存在的软链指向外部 → realpath 逃逸），
  // 这里就会拿同一个相对名去每个授权目录再试一遍 —— 命中即返回 ok。于是
  // 「写 sandbox/link/x 被越界闸拒绝」静默变成「写 authorized/link/x」，回执还报成功。
  // （硬链接拒绝不走这条：`verdict.ok` 为真时上面那行直接 return，根本到不了这里。）
  if (absolute && allowedDirs && allowedDirs.length > 0) {
    const alt = tryAllowedDirsSync(candidate, forWrite, allowedDirs);
    if (alt) return alt;
  }
  return verdict;
}

/** 异步解析（AUDIT-036）：非阻塞；fs 可注入供测试 stub 断言。 */
export async function resolveInSandboxAsync(
  sandboxRoot: string,
  rel: string,
  forWrite = false,
  fs: JailFs = realFs,
  allowedDirs?: string[],
): Promise<JailVerdict> {
  const input = validateInput(rel);
  if ('ok' in input) return input;
  const candidate = input.candidate;

  const absolute = isAbsoluteCandidate(candidate);
  if (absolute && (!allowedDirs || allowedDirs.length === 0)) {
    return { ok: false, code: 'PATH_ABSOLUTE', message: '只允许沙箱内的相对路径（或已在白名单中的绝对路径），拒绝绝对路径' };
  }

  const root = await realSandboxRootAsync(sandboxRoot, fs);
  const resolved = path.resolve(root, candidate);

  let realTarget: string;
  if (await fs.exists(resolved)) {
    try { realTarget = await fs.realpath(resolved); } catch { return { ok: false, code: 'PATH_TRAVERSAL', message: '路径是悬空符号链接，无法解析真实目标' }; }
  } else if (forWrite) {
    // 新叶子：取最近存在祖先的 realpath 再挂回剩余段（唯一实现见 nearestExistingAncestorAsync）。
    realTarget = await nearestExistingAncestorAsync(resolved, fs);
  } else {
    realTarget = resolved;
  }

  const verdict = computeVerdict(root, realTarget, forWrite);
  if (verdict.ok) return (forWrite ? await danglingLinkRejection(resolved, root) : null) ?? (await hardlinkRejection(realTarget)) ?? verdict;
  // 与同步分支同一契约：allowDirs 只兜底**绝对**候选（相对路径永远是沙箱根的事）。
  if (absolute && allowedDirs && allowedDirs.length > 0) {
    const alt = await tryAllowedDirsAsync(candidate, forWrite, allowedDirs, fs);
    if (alt) return alt;
  }
  return verdict;
}

/**
 * 解析「在哪个项目根里干活」——给 test.run 这类需要 cwd 的工具用。
 * 沙箱根是 Agent 的读写地盘，但不是项目根：仓库在它外面，直接用沙箱会让
 * test.run 在空目录里跑，永远绿/读不到报告。
 *
 * 判据（任一即可）：1) 沙箱内；2) 某个 allowDir 内；3) 某个 allowDir 的上级。
 * 第 3 条不放大可写范围——写盘仍走 resolveInSandbox + allowDirs，这里只决定
 * 子进程 cwd 与 vitest/tsc 二进制来源。
 * Windows 上大小写不敏感，前缀比较统一转小写。
 */
export type ProjectRootVerdict =
  | { ok: true; absolutePath: string }
  | { ok: false; code: 'PATH_ABSOLUTE' | 'PATH_TRAVERSAL' | 'PATH_OUTSIDE_SANDBOX' | 'PATH_RESERVED'; message: string };

function within(child: string, parent: string): boolean {
  // 大小写折叠只在 Windows 上做：POSIX 上 `/a/Repo` 与 `/a/repo` 是两个不同目录，
  // 无条件 toLowerCase 等于把授权目录的范围悄悄放大（与注释所述的平台语义对齐）。
  const fold = (value: string): string => (process.platform === 'win32' ? value.toLowerCase() : value);
  const c = fold(child);
  const p = fold(parent);
  return c === p || c.startsWith(p.endsWith(path.sep) ? p : p + path.sep);
}

/**
 * 盘根（`D:\`、`/`）：`dirname(p) === p`。
 *
 * 为什么单独判：`within(realDir, realTarget)` 是**传递**的 —— 授权目录的任意祖先都成立。
 * 注释里的意图是「把整包当项目」（上一级），但实现允许一路上溯到盘根，
 * 于是 `root: "D:\\"` 也能过闸，把整台机器的盘当项目根交给 test.run / type.check 当 cwd。
 * 盘根没有任何合法用途，直接排除；非盘根的祖先仍按原意图放行。
 */
function isFilesystemRoot(p: string): boolean {
  return path.dirname(p) === p;
}

export async function resolveProjectRoot(
  sandboxRoot: string,
  raw: string,
  allowedDirs?: string[],
  fs: JailFs = realFs,
): Promise<ProjectRootVerdict> {
  const input = validateInput(raw);
  // validateInput 只会返回两种：`{candidate}`（通过）或 `{ok:false,code,message}`（拒绝）。
  // 这里按 candidate 判别，再用 ok===false 取错误字段——直接 `'ok' in input` 不够精确，
  // 因为 InputVerdict 里还并了 ok:true 的 JailVerdict 形态。
  if (!('candidate' in input)) {
    if (input.ok === false) {
      return { ok: false, code: input.code, message: input.message };
    }
    return { ok: false, code: 'PATH_OUTSIDE_SANDBOX', message: '路径校验失败' };
  }

  const root = await realSandboxRootAsync(sandboxRoot, fs);
  const resolved = path.resolve(root, input.candidate);

  let realTarget: string;
  try {
    realTarget = await fs.realpath(resolved);
  } catch {
    return {
      ok: false,
      code: 'PATH_OUTSIDE_SANDBOX',
      message: `项目根不存在或无法解析：${resolved}`,
    };
  }

  if (within(realTarget, root)) return { ok: true, absolutePath: realTarget };

  const dirs = allowedDirs ?? [];
  for (const dir of dirs) {
    let realDir: string;
    try {
      realDir = await fs.realpath(path.resolve(dir));
    } catch {
      continue;
    }
    // 授权目录本身，或它的上级 —— 前者是「就在这里跑」，后者是「把整包当项目」。
    // 盘根除外：它是任意授权目录的祖先，放行等于把整盘当项目（见 isFilesystemRoot）。
    if (within(realTarget, realDir) || (within(realDir, realTarget) && !isFilesystemRoot(realTarget))) {
      return { ok: true, absolutePath: realTarget };
    }
  }

  return {
    ok: false,
    code: 'PATH_OUTSIDE_SANDBOX',
    message: `项目根必须是沙箱内、某个授权目录内、或授权目录的上级：${realTarget}`,
  };
}

/** 同步：在 allowDirs 内逐个尝试解析 + 真实路径判定（防 symlink 逃逸）。返回首个落在某 allowDir 内的 verdict。 */
function tryAllowedDirsSync(candidate: string, forWrite: boolean, allowedDirs: string[]): JailVerdict | null {
  for (const dir of allowedDirs) {
    const dirResolved = path.resolve(dir, candidate); // 绝对 candidate 时 = candidate（path.resolve 忽略 base）
    let realTarget: string;
    if (existsSync(dirResolved)) {
      realTarget = realpathSync(dirResolved);
    } else if (forWrite) {
      let ancestor = path.dirname(dirResolved);
      let rest = path.basename(dirResolved);
      for (;;) {
        if (existsSync(ancestor)) {
          realTarget = path.join(realpathSync(ancestor), rest);
          break;
        }
        const parent = path.dirname(ancestor);
        if (parent === ancestor) {
          realTarget = dirResolved;
          break;
        }
        rest = path.join(path.basename(ancestor), rest);
        ancestor = parent;
      }
    } else {
      realTarget = dirResolved;
    }
    const decisionRoot = realSandboxRoot(dir);
    const v = computeVerdict(decisionRoot, realTarget, forWrite);
    if (v.ok) return danglingLinkRejectionSync(dirResolved, decisionRoot) ?? v;
  }
  return null;
}

/** 异步版 tryAllowedDirs（fs 可注入，便于 AUDIT-036 stub 断言）。 */
async function tryAllowedDirsAsync(
  candidate: string,
  forWrite: boolean,
  allowedDirs: string[],
  fs: JailFs,
): Promise<JailVerdict | null> {
  for (const dir of allowedDirs) {
    const dirResolved = path.resolve(dir, candidate);
    let realTarget: string;
    if (await fs.exists(dirResolved)) {
      realTarget = await fs.realpath(dirResolved);
    } else if (forWrite) {
      realTarget = await nearestExistingAncestorAsync(dirResolved, fs);
    } else {
      realTarget = dirResolved;
    }
    // 判决根必须 realpath（与主路径同口径）：dir 本身是软链或 8.3 短名时，
    // 拿未解析的 dir 去 relative 会得出以 '..' 开头的相对路径 → 合法写入被误拒。
    const decisionRoot = await realSandboxRootAsync(dir, fs);
    const v = computeVerdict(decisionRoot, realTarget, forWrite);
    if (v.ok) return (await danglingLinkRejection(dirResolved, decisionRoot)) ?? v;
  }
  return null;
}

/** 「最近存在祖先 + 重新挂接剩余段」的唯一实现（原先四份：同步/异步 × 主路径/allowDirs，见 NEW11 S1-2）。 */
export function nearestExistingAncestorSync(target: string): string {
  let ancestor = path.dirname(target);
  let rest = path.basename(target);
  for (;;) {
    try { if (existsSync(ancestor)) return path.join(realpathSync(ancestor), rest); } catch (err) { console.warn('[path-jail] realpath 失败，继续上溯:', err instanceof Error ? err.message : String(err)); }
    const parent = path.dirname(ancestor);
    // 到根仍不存在：不再上溯，也不在此处编造路径，交给越界判决。
    if (parent === ancestor) return target;
    rest = path.join(path.basename(ancestor), rest);
    ancestor = parent;
  }
}
/** 异步版（fs 可注入：AUDIT-036 的 stub 判据靠它断言「确实走了异步 realpath」）。 */
export function nearestExistingAncestorAsync(target: string, fs: JailFs = realFs): Promise<string> {
  return climbAncestorAsync(path.dirname(target), path.basename(target), fs, target);
}
/** 上溯一步：命中即返回 realpath 拼接；到根仍不存在返回 target；否则递归上溯（替代 for(;;) 消 L2Q-await-in-loop）。 */
async function climbAncestorAsync(ancestor: string, rest: string, fs: JailFs, target: string): Promise<string> {
  try { if (await fs.exists(ancestor)) return path.join(await fs.realpath(ancestor), rest); } catch (err) { console.warn('[path-jail] realpath 失败，继续上溯:', err instanceof Error ? err.message : String(err)); }
  const parent = path.dirname(ancestor);
  if (parent === ancestor) return target;
  return climbAncestorAsync(parent, path.join(path.basename(ancestor), rest), fs, target);
}