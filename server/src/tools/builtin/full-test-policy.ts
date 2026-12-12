/**
 * 完整测试调用判定：完整 vitest / npm test 必须走 agent.verify，而不是 sys.exec。
 *
 * ── 本文件的测试备注（目的 / 运行方式 / 预期结果）───────────────
 * 1. 测试目的：钉住「什么算全量跑」的判定边界 ——
 *    - `npm test` / `npm run test:*` 必须拒（code=INVALID_ARGS）；
 *    - 指向 vitest 且**没有**给出测试文件目标的 argv 必须拒：
 *      `run` / `--run` / `--run=…`、以及**裸 `vitest`**（无子命令 = 跑全部）都在此列；
 *    - 给了测试文件目标（如 `run tests/x.test.ts`）必须放行，
 *      否则 Agent 只能退回 sys.exec，处处要人批，纪律反而被绕开；
 *    - 只做自省/枚举的形态（`--version` / `--help` / `vitest list`）必须放行：
 *      它们不执行用例，拦住只会制造噪声。
 * 2. 运行方式（仓库根）：
 *    `cd server && npx vitest run tests/tool-selection-policy.test.ts`（4 例：提示词 / 完整 vitest / npm test / 单文件放行）
 *    `cd server && npx vitest run tests/self-upgrade/full-test-guard-miss-dash-run.test.ts`（`--run` 两例 + `npm run test:ci` 一例）
 * 3. 预期结果：两套件全绿（本轮实测：`tool-selection-policy.test.ts` 4/4、
 *    `full-test-guard-miss-dash-run.test.ts` 5/5）。
 *    覆盖缺口要说清：这两套件**没有**裸 `vitest` 的用例，所以「裸 vitest 被拒」
 *    这条契约本轮是用一次性探针钉住的（Node ≥22.6）：
 *      `cd server && node --experimental-strip-types --input-type=module -e
 *       "const p = await import('./src/tools/builtin/full-test-policy.ts');
 *        console.log(p.fullTestVerdict('vitest', []))"`
 *    预期 → 非 null（DENY INVALID_ARGS）；`fullTestVerdict('npx',['vitest'])` 同样 DENY；
 *    `fullTestVerdict('vitest',['run','tests/a.test.ts'])` → null（放行）。
 *    本轮实测输出：`vitest [] => DENY`、`npx ["vitest"] => DENY`、
 *    `vitest ["run","tests/a.test.ts"] => ALLOW`、`vitest ["list"] => ALLOW`、
 *    `vitest ["--version"] => ALLOW`、`npm ["run","test:ci"] => DENY`。
 *
 * ── 本文件在架构里挡的是什么 ────────────────────────────────
 * `sys-exec.policy.ts` 在**白名单判定之前**调用本函数（见该文件 `fullTestVerdict` 调用点），
 * 因此这里是「Agent 用命令行跑全量」的唯一闸门。闸门漏一种写法，比没有闸门更糟：
 * 读数表会显示闸门存在，纪律却已经被绕过。
 * 历史缺口（本文件已修）：判定只在出现 `run` / `--run` 时生效，于是裸 `vitest`
 * 与 `npx vitest`（都不带 run，等价于跑全部）被放行。
 */
import type { ExecCommandVerdict } from './sys-exec.policy.js';

/** 测试文件目标：命中即视为「定向跑」，与覆盖率无关。 */
const TEST_FILE_RE = /\.(?:test|spec|bench)\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/i;
/** 不执行用例的 vitest 子命令（只枚举/自省）。 */
const NON_RUNNING_SUBCOMMANDS = new Set(['list', 'help']);
/** 不执行用例的 vitest 开关（--version 只打印版本后退出）。 */
const NON_RUNNING_FLAGS = new Set(['--version', '-v', '--help', '-h']);

/**
 * 包管理器全局开关里**会吃掉下一个 token** 的那些（`--prefix <dir>`、`-w <name>`、
 * `--cwd <dir>` …；npm / yarn / pnpm / bun 四家的并集）。
 *
 * 为什么必须知道它们：`npm -s test`、`npm --prefix server test`、
 * `pnpm --filter client run test:ci` 都是合法调用，脚本名排在开关**之后**。
 * 只取 `raw[0]` / `raw[1]` 会把开关本身当成脚本名 → 判定失配 → 返回 null → 放行，
 * 于是「用命令行跑全量」出现一种廉价绕法（闸门漏一种写法比没有闸门更糟）。
 *
 * NEW14：这张表从「npm 专用」升级为「包管理器通用」——判定已经按语义归一
 * （见 packageManagerTestScript），取位开关也必须同口径，否则换个包管理器就丢位。
 */
const PM_VALUE_FLAGS = new Set([
  '--prefix', '--workspace', '-w', '--registry', '--userconfig', '--cache', '--loglevel',
  '--globalconfig', '--logs-max', '--omit', '--include', '--install-strategy', '--location',
  '--tag', '--save-prefix', '--scope', '--proxy', '--https-proxy', '--cafile', '--auth-type',
  // yarn / pnpm / bun
  '--cwd', '--dir', '-c', '--modules-folder', '--cache-folder', '--store-dir',
  '--virtual-store-dir', '--config', '--reporter', '--filter', '--filter-prod', '--shell-emulator',
]);

/** 取包管理器的「位置参数」序列：跳过 `-s` / `--flag` / `--flag=value` / 需取值的开关。 */
function pmPositionals(raw: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const token = raw[i]!;
    if (token.startsWith('-')) {
      // `--flag=value` 自带取值；其余在 PM_VALUE_FLAGS 里的开关要连下一个 token 一起跳过。
      if (!token.includes('=') && PM_VALUE_FLAGS.has(token.toLowerCase())) i += 1;
      continue;
    }
    out.push(token);
  }
  return out;
}

/**
 * 包管理器的 runner 侧简写（`npm run` / `npm rum` / `npm run-script` / `yarn run` /
 * `pnpm run` 是同一件事）。
 *
 * 为什么单列：`npm rum test` 与 `npm run test` 跑的是同一个脚本，但前者在
 * 「positionals[0] === 'run'」这种枚举式判定里不成立 → 判定失配 → 放行。
 * 判定必须是「把写法归一化成规范名，再比规范名」，而不是「把见过的写法列成一张表」。
 */
const PM_RUN_ALIASES: readonly string[] = ['run', 'run-script', 'rum'];

/** npm 的 test 家族脚本名（含官方简写 `t` / `tst`；`test:ci` / `test:unit` … 同族）。 */
const NPM_TEST_ALIASES: readonly string[] = ['t', 'tst', 'test'];

/**
 * 脚本名 → 规范名。返回 null 表示「不是 test 家族」。
 * 别名与全名在此收敛成同一个返回值 `'test'`，所以下游只有一条判据、一个错误文案。
 */
function canonicalTestScript(script: string): string | null {
  if (NPM_TEST_ALIASES.includes(script)) return 'test';
  // `test:ci` / `test:ac` …：带冒号后缀时脚本名必须**自带 test 前缀**才算同族。
  return script.startsWith('test:') && script.length > 'test:'.length ? script : null;
}

/**
 * 包管理器 → 规范名。返回 null 表示「不是能跑 package.json 脚本的包管理器」。
 *
 * NEW14（N14-2）：判据必须落在「包管理器 + 脚本名」这个**语义**上。
 * 旧实现只认 `npm` / `npm.cmd`，于是 `yarn test` / `pnpm test` / `bun test`
 * 全部放行 —— 它们跑的是同一个 `package.json` 的 `test` 脚本，闸门等于不存在。
 * 这与 N13-1（改认 npm 别名）是同一个家族的第三次复发：**别枚举拼写，归一化语义**。
 */
const PACKAGE_MANAGER_ALIASES: Record<string, string> = {
  npm: 'npm',
  'npm.cmd': 'npm',
  yarn: 'yarn',
  'yarn.cmd': 'yarn',
  yarnpkg: 'yarn',
  pnpm: 'pnpm',
  'pnpm.cmd': 'pnpm',
  bun: 'bun',
  'bun.exe': 'bun',
};

/** 包管理器的 test 家族脚本（test / t / tst / test:ci / test:unit …）默认都是全量跑。 */
function packageManagerTestScript(
  name: string,
  raw: readonly string[],
): { manager: string; script: string } | null {
  const manager = PACKAGE_MANAGER_ALIASES[name];
  if (manager === undefined) return null;
  const positionals = pmPositionals(raw).map((token) => token.toLowerCase());
  const head = positionals[0];
  // runner 侧同样要归一化：`npm rum test` 的脚本名在 positionals[1]，不在 [0]。
  const runner = typeof head === 'string' && PM_RUN_ALIASES.includes(head);
  const script = runner ? positionals[1] : head;
  if (typeof script !== 'string') return null;
  const canonical = canonicalTestScript(script);
  return canonical === null ? null : { manager, script: canonical };
}

function isVitestToken(token: string): boolean {
  return /(^|[\\/])vitest(\.mjs)?$/i.test(token) || token.toLowerCase() === 'vitest';
}

/**
 * 抽出 vitest 自身的 argv。
 * - `node node_modules/vitest/vitest.mjs …` / `npx vitest …`：取 vitest 标记之后的参数；
 * - `command` 本身就是 vitest：参数表就是它的 argv。
 */
function vitestArgv(command: string, raw: readonly string[]): { seen: boolean; argv: string[] } {
  const at = raw.findIndex((a) => isVitestToken(a));
  if (at >= 0) return { seen: true, argv: raw.slice(at + 1) };
  if (isVitestToken(command.trim())) return { seen: true, argv: [...raw] };
  return { seen: false, argv: [] };
}

function reject(hit: string): ExecCommandVerdict {
  return {
    ok: false,
    code: 'INVALID_ARGS',
    message: `sys.exec 不允许运行完整 vitest / npm test：会撞工具超时（命中：${hit}）`,
    suggestion: '改用 agent.verify(package="server", checks=["test"])；单文件测试用 test.run',
  };
}

export function fullTestVerdict(command: string, args: readonly string[]): ExecCommandVerdict | null {
  const name = command.trim().toLowerCase();
  const raw = args.map((a) => String(a));

  const fullTest = packageManagerTestScript(name, raw);
  if (fullTest !== null) return reject(`${fullTest.manager} 脚本 "${fullTest.script}"`);

  const { seen, argv } = vitestArgv(command, raw);
  if (!seen) return null;

  const lowered = argv.map((a) => a.toLowerCase());
  // 自省/枚举形态不执行用例：拦住它们只会让调用方改用别的工具，纪律并不因此更强。
  if (lowered.some((a) => NON_RUNNING_FLAGS.has(a))) return null;
  const subcommand = lowered.find((a) => !a.startsWith('-'));
  if (subcommand !== undefined && NON_RUNNING_SUBCOMMANDS.has(subcommand)) return null;
  // 任一位置出现测试文件目标都算定向跑（`run` 之前、之后、`watch` 之后都一样）。
  if (argv.some((a) => TEST_FILE_RE.test(a))) return null;

  const runToken = argv.find((a) => {
    const token = a.toLowerCase();
    return token === 'run' || token === '--run' || token.startsWith('--run=');
  });
  // 没有 run 也是全量：裸 `vitest` 默认跑全部用例（watch 模式下只是改成持续跑）。
  return reject(runToken ?? '`vitest` 无测试文件目标');
}

/*
 * ── 测试运行备注（NEW13 增补：npm 别名）────────────────────────────────────
 * 测试目的：钉住「npm 的官方简写不得绕过全量测试闸」这条不变式（N13-1）。
 *   必须拒：`npm t` / `npm tst` / `npm run test` / `npm run-script test` / `npm rum test`
 *           / `npm run test:ci`（别名与全名必须落到**同一条**判据、同一个文案）。
 *   必须放：`npm run build`（非 test 家族）；带**真实测试文件目标**的定向跑
 *           （`node node_modules/vitest/vitest.mjs run tests/x.test.ts`）。
 * 运行方式：候选判据尚未进 `tests/`（该目录属人所有，需 promote + 重锚基线），先跑候选：
 *           cd server && npx vitest run candidates/new13-full-test-alias.candidate.ts
 * 预期结果：前 5 例全 DENY（文案统一为 `npm 脚本 "test"`），后 2 例 ALLOW。
 * 已跑读数（NEW13）：`node --experimental-strip-types` 探针 10 例 —— 4 个别名写法全 DENY，
 *           `npm run build` 与「vitest run 单文件」全 ALLOW。
 * 回归信号：把 `npmTestScript` 改回 `positionals[0] === 'run'` 的枚举式判定，
 *           别名 4 例必须转红；不红说明判据钉的只是「见过的那一种写法」。
 *//*
 * ── 测试运行备注（NEW14 增补：包管理器归一化 N14-2）──────────────────────────
 * 测试目的：钉住「换一个包管理器不能绕过全量测试闸」这条不变式。
 *   必须拒：`yarn test`、`pnpm test`、`pnpm run test`、`bun test`、`npm t`、
 *           `npm rum test:ci`、`pnpm --filter client run test`（开关吃掉取值后仍要归位）、
 *           `yarn --cwd server test`
 *   必须放：`yarn build`、`pnpm run lint`、`npm run build`、
 *           `node node_modules/vitest/vitest.mjs run tests/x.test.ts`
 * 运行方式（候选判据尚未进 `tests/` —— 该目录属人所有，需 promote + 重锚基线）：
 *   cd server && node --import tsx --input-type=module -e "import('./src/tools/builtin/full-test-policy.ts').then(m=>{for (const [c,a] of [['pnpm',['run','test']],['yarn',['--cwd','server','test']],['bun',['test']],['yarn',['build']]]) console.log(c,a.join(' '), m.fullTestVerdict(c,a)?'DENY':'ALLOW');})"
 * 预期结果：3 例 DENY（文案分别为 `pnpm 脚本 "test"` / `yarn 脚本 "test"` / `bun 脚本 "test"`），
 *           `yarn build` 判 ALLOW（返回 null）。
 * 回归信号：
 *   1. 把 `PACKAGE_MANAGER_ALIASES` 退回 `if (name !== 'npm' && name !== 'npm.cmd') return null;`
 *      → `yarn/pnpm/bun` 三例转 ALLOW，红；
 *   2. 把 `PM_VALUE_FLAGS` 里的 `--cwd` / `--filter` 删掉 → `yarn --cwd server test`
 *      把 `server` 当脚本名 → ALLOW，红。
 */