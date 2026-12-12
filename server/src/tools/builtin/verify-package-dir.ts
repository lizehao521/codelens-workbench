/**
 * 包名 → 目录解析（agent.verify 专用：纯函数 + 只读 stat，不执行任何命令）。
 *
 * 从 `agent-verify.tool.ts` 抽出的原因有两个：
 *   ① 行数棘轮（单文件 ≤300 行）——把「证据链」写进注释不能靠抬高上限换取；
 *   ② 这是**闸门自身**的定位逻辑，值得单独被读、单独被验。
 *
 * ## 为什么不能「server = 沙箱根」（2026-12-11 实证修正）
 *
 * 旧实现 `if (kind === 'server') return sandboxRoot;` 隐含一个前提：沙箱根就是 server 包目录。
 * 但 DSH 工作区模式下 `SANDBOX_ROOT` = **仓库根**，于是 `package=server` 解析到仓库根，
 * 读到根 package.json 的 `verify: ["check:config"]`，回执变成 `可用：check:config` ——
 * 调用方看到的是「你传错脚本名」，而不是「闸门跑错了包」。这属于**闸门静默退化**：
 * 工具在用、通过/失败读数都在，但验的不是该验的东西。
 * 同理 client 分支用 `parent/client`，在仓库根约定下 cwd 会指向仓库的父目录（沙箱外）。
 *
 * ## 判据顺序（先硬后软，软判据不许越出沙箱根）
 *
 *   1. **name 证据**：候选目录的 package.json `name` 命中期望包名 → 直接采用。
 *      这是唯一允许选中沙箱外候选的判据（保留 `root` 取父目录的既有约定）。
 *   2. **声明证据**：沙箱根内的候选中，第一个真的声明了非空 `verify` 的 → 采用。
 *   3. **存在性兜底**：保持历史行为（第一个存在 package.json 的候选）；全都不存在就返回
 *      首选候选，让调用方走 PACKAGE_NOT_FOUND 报出具体路径，而不是猜。
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export type VerifyPackage = 'server' | 'client' | 'root';

/** 包名证据：只有 name 对得上，才算「解析到了那个包」，而不是它的邻居。 */
const EXPECTED_PACKAGE_NAMES: Record<VerifyPackage, readonly string[]> = {
  server: ['codelens-server'],
  client: ['codelens-client'],
  root: ['codelens'],
};

/** 读取 package.json 的 name；文件缺失/损坏/无名一律 null（判据不足，不猜）。 */
export function packageNameOf(dir: string): string | null {
  try {
    const parsed = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as { name?: unknown };
    return typeof parsed.name === 'string' ? parsed.name : null;
  } catch {
    return null;
  }
}

/** 该目录的 package.json 是否真的声明了非空 verify（次优证据，仅限沙箱内候选）。 */
function declaresVerify(dir: string): boolean {
  try {
    const parsed = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as { verify?: unknown };
    return Array.isArray(parsed.verify) && parsed.verify.length > 0;
  } catch {
    return false;
  }
}

/** 候选是否落在沙箱根内（沙箱外的目录只能靠 name 证据入选，不能靠「有 verify」入选）。 */
function isInside(root: string, dir: string): boolean {
  const rel = path.relative(root, dir);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/** 包名 → 目录。只认三个固定包名，避免把任意路径变成可执行 cwd。 */
export function resolvePackageDir(kind: VerifyPackage, sandboxRoot: string): string {
  const parent = path.resolve(sandboxRoot, '..');
  const candidates =
    kind === 'server'
      ? [path.join(sandboxRoot, 'server'), sandboxRoot, path.join(parent, 'server')]
      : kind === 'client'
        ? [path.join(sandboxRoot, 'client'), path.join(parent, 'client')]
        : [parent, sandboxRoot];

  for (const dir of candidates) {
    const name = packageNameOf(dir);
    if (name !== null && EXPECTED_PACKAGE_NAMES[kind].includes(name)) return dir;
  }
  const insideWithVerify = candidates.find((dir) => isInside(sandboxRoot, dir) && declaresVerify(dir));
  if (insideWithVerify) return insideWithVerify;
  const existing = candidates.find((dir) => existsSync(path.join(dir, 'package.json')));
  return existing ?? candidates[0]!;
}

/** 拒绝执行时的读数形状（`shell:true` 拼接点自查失败；与 VerifyCheckResult 结构兼容）。 */
export interface SpawnRefusal {
  name: string;
  script: string;
  exitCode: null;
  passed: false;
  timedOut: false;
  durationMs: 0;
  tail: string;
}

/**
 * 「脚本名不合法 → 拒绝拼进 shell」这条路径的唯一实现（NEW13）。
 *
 * 为什么单独成函数而不是在 runOne 里内联对象字面量：agent-verify.tool.ts 的行数
 * 上限是 300 行且不在存量豁免清单里（`check-file-size` 的口径是「新文件 ≤300」），
 * 内联会当场越线。抽出来还顺带让「拒绝读数」可被判据逐字段比对。
 */
export function refuseSpawn(entry: { name: string; script: string }): SpawnRefusal {
  return {
    name: entry.name,
    script: entry.script,
    exitCode: null,
    passed: false,
    timedOut: false,
    durationMs: 0,
    tail: `拒绝执行：脚本名不合法（${entry.name}）`,
  };
}

/*
 * ── 测试运行备注（RSI 审查 NEW3 增补）──────────────────────────────────────
 * 测试目的：钉住「验证闸门不退化」——仓库根作沙箱根时 server 必须解析到 `server/`，
 *          不得落回根包的 `verify: ["check:config"]`；同时不得把 cwd 指到沙箱外。
 * 运行方式：cd server && node node_modules/vitest/vitest.mjs run tests/self-upgrade/agent-verify.test.ts
 * 契约复核：cd server && node --experimental-strip-types --import ../tmp/probe/ts-resolve.mjs \
 *             --input-type=module -e "import {resolvePackageDir} from './src/tools/builtin/verify-package-dir.ts'; …"
 * 预期结果：用例 11/11 通过（本轮实测）；仓库根为沙箱根 → server=`server`、client=`client`、
 *          root=仓库根；server 目录为沙箱根（旧约定）→ server 解析为自身。
 * 回归风险：改包名必须同步 EXPECTED_PACKAGE_NAMES，否则回落到「沙箱内有 verify」的次优判据。
 *//*
 * ── 测试运行备注（NEW13 增补：refuseSpawn）─────────────────────────────────
 * 测试目的：钉住「拒绝拼进 shell」的读数形状 —— 脚本名不合法时，agent.verify 必须给出一条
 *           `passed:false / exitCode:null` 的失败读数，而不是抛错、也不是让
 *           `spawn(..., {shell:true})` 去解释那个字符串（N13-7 的加固点）。
 * 运行方式：cd server && npx vitest run tests/self-upgrade/agent-verify.test.ts   （11/11 实跑通过）
 * 契约复核：cd server && node --experimental-strip-types --input-type=module \
 *             -e "import {refuseSpawn} from './src/tools/builtin/verify-package-dir.ts';console.log(refuseSpawn({name:'t&calc',script:'x'}))"
 * 预期结果：`tail` = `拒绝执行：脚本名不合法（t&calc）`，`passed:false`，`exitCode:null`。
 * 回归信号：把 runOne 里的 `SCRIPT_NAME.test(...)` 自查删掉 → 上面这行会真的交给 shell 执行；
 *           本文件的用例不会转红，所以这条必须以「拒绝读数」的形式被单独断言。
 *//**
 * 失败回执的可诊断性（G1 修法，工具层自足）。
 *
 * 为什么必须在工具层做：执行器的**失败**路径只把 `error.message` 渲染成模型可见的
 * observation（`executor.service.ts` 的 `recordFailure`），`data.checks[*].tail` 进了
 * `tool_results` 与 SSE，却进不了观察。于是人/模型看到的是「以下脚本未通过：test」，
 * 不知道红在哪一行。把每脚本末段证据拼进 message，等于让错误通道自带证据链，
 * 不依赖下游渲染器的实现细节。
 *
 * 截到 1800 字符：失败回执本身也会被 executor 的 token 硬顶再裁一次，
 * 留太长只会把**第一处**失败信息挤掉（尾部才是退出码与断言）。
 */
export function formatVerifyFailure(
  failedNames: readonly string[],
  checks: ReadonlyArray<{ name: string; passed: boolean; tail?: string }>,
): string {
  const head = `以下脚本未通过：${failedNames.join('、')}`;
  const tails = checks
    .filter((c) => !c.passed && (c.tail ?? '').trim().length > 0)
    .map((c) => `— ${c.name}\n${c.tail!.trim()}`);
  if (tails.length === 0) return head;
  const evidence = tails.join('\n');
  return `${head}\n${evidence.length > 1800 ? evidence.slice(-1800) : evidence}`;
}