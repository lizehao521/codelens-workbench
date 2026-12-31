/**
 * MCP 配置路径纪律：相对路径统一按 cwd 解析。
 *
 * 缺陷背景（backlog `mcp-config-absolute-path-drift`）：`config/mcp-servers.json`
 * 里的 `args` 与 `env`（如 KB_FILE）曾写死 Windows 绝对路径，换环境（Linux 沙箱 /
 * 桌面打包）必然 spawn 失败；两次实测（2026-12-17 / 12-18）都需要人工改回相对路径。
 * 根因不是「忘了改」，而是**没有约定路径解析纪律**：配置里写相对路径时，
 * 由谁、相对谁解析，代码里没有答案 —— 于是它随进程 cwd 漂移。
 *
 * 本模块把这条纪律写成纯函数：相对路径 → 相对该 server 的 cwd（显式 `cwd` 优先，
 * 否则进程 cwd）解析为绝对路径；绝对路径原样保留。纯函数便于被破坏夹具打红。
 */
import path from 'node:path';
import type { McpServerConfig } from './mcp-config.store.js';

/** 看起来像「文件路径」的值：含路径分隔符。 */
const PATH_LIKE_RE = /[\\/]/;

/** 单点 URI scheme 判定（args 与 env 共用）：`scheme:` 前缀，含 http:// / file:// / node:fs / mailto: / data: / urn:。 */
const URI_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;
function hasUriScheme(value: string): boolean {
  return URI_SCHEME_RE.test(value);
}

/** 单点判定：这个 argv 项该按路径解析，还是原样保留（flag / URI / 空串）。 */
export function classifyMcpArg(arg: string): 'path' | 'verbatim' {
  return arg.length > 0 && !arg.startsWith('-') && !hasUriScheme(arg) ? 'path' : 'verbatim';
}

/** 显式「相对路径前缀」：./x、../x、.\x、..\x（只有这四种形态才认作路径值）。 */
const EXPLICIT_RELATIVE_RE = /^\.\.?[\\/]/;

/**
 * argv 项 → 解析后的 argv 项。契约（R130-C3/C4；R131-C1 收紧）：
 * - 空串 / `scheme:` 项（含 file://、node:fs）→ 原样保留；
 * - 不含 `=` 的 `-x` / `--flag` / `--` → 原样保留；
 * - `--flag=<值>` → 仅当右侧是**显式相对路径前缀**（`./` `../` `.\` `..\`）且无 scheme 才归一为
 *   `<cwd>/<值>`；其余一律原样保留 —— 裸相对值（`--config=x.json`、`--path=sub/x`）与含 `/` 的
 *   非路径值（`--accept=text/html`、`--header=X-A/B`）都不猜（R131-C1：按「含分隔符」猜会误改后者）；
 * - 其余非空项 → 相对路径按 cwd 解析，绝对路径原样。
 */
function resolveArg(arg: string, cwd: string): string {
  if (classifyMcpArg(arg) !== 'path') {
    if (!arg.startsWith('-')) return arg;
    const eq = arg.indexOf('=');
    if (eq < 0) return arg;
    const value = arg.slice(eq + 1);
    if (value.length === 0 || path.isAbsolute(value) || hasUriScheme(value) || !EXPLICIT_RELATIVE_RE.test(value)) return arg;
    return `${arg.slice(0, eq)}=${path.resolve(cwd, value)}`;
  }
  return path.isAbsolute(arg) ? arg : path.resolve(cwd, arg);
}

/** env 值是否是路径（用于决定要不要按 cwd 解析）。 */
function isPathLike(value: string): boolean {
  if (value.length === 0 || hasUriScheme(value)) return false;
  return PATH_LIKE_RE.test(value);
}

/**
 * 把一条 MCP server 配置里的相对路径解析成绝对路径。
 *
 * - `cwd`：显式声明则原样（解析为绝对），否则用 `baseCwd`（进程 cwd）。
 * - `args`：相对路径按 cwd 解析；绝对路径不动；flag 与 URI 按 resolveArg 的契约原样保留。
 * - `env`：只有「像路径」的值才解析 —— 开关 / 数字 / URI 一律不碰。
 *
 * 不修改入参（返回新对象），保证调用方持有的配置不被就地改写。
 */
export function resolveServerEntryPaths(
  entry: Pick<McpServerConfig, 'command' | 'args' | 'env' | 'cwd'>,
  baseCwd: string,
): Pick<McpServerConfig, 'command' | 'args' | 'env' | 'cwd'> {
  const cwd = entry.cwd ? path.resolve(baseCwd, entry.cwd) : baseCwd;
  const args = entry.args.map((arg) => resolveArg(arg, cwd));
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(entry.env)) {
    env[key] = path.isAbsolute(value) || !isPathLike(value) ? value : path.resolve(cwd, value);
  }
  return { command: entry.command, args, env, cwd };
}

/**
 * spawn 入口的完整形态：在解析后的 entry 之上叠一层被 scrub 过的父进程环境。
 *
 * 为什么把这两步合在一处：`mcp-manager.service.ts` 是行数棘轮闸盯着的存量文件
 * （上限 358 行），接线时在它里面写「解析 + 合并 env」的样板会越线（R122-C1 实测
 * 362 行 > 358）。把这段机械样板收进本模块，管理器里只剩一次调用 —— 接线仍在
 * 管理器里（可静态查证），行数不涨。
 *
 * 合并顺序刻意固定：`scrubEnv(process.env)` 在下、`entry.env` 在上 —— 配置里的值
 * 覆盖进程环境，与改动前的 `{ ...scrubEnv(process.env), ...config.env }` 逐键等价。
 */
export function resolveSpawnEntry(
  config: Pick<McpServerConfig, 'command' | 'args' | 'env' | 'cwd'>,
  scrubEnv: (env: NodeJS.ProcessEnv) => Record<string, string>,
  parentEnv: NodeJS.ProcessEnv = process.env,
  baseCwd: string = process.cwd(),
): { command: string; args: string[]; env: Record<string, string>; cwd: string } {
  const resolved = resolveServerEntryPaths(config, baseCwd);
  return {
    command: resolved.command,
    args: resolved.args,
    env: { ...scrubEnv(parentEnv), ...resolved.env },
    cwd: resolved.cwd ?? baseCwd,
  };
}
