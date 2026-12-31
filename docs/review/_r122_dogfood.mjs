/**
 * 自用验用（轮 122 · C1；R129-C2 ROOT 锚定脚本位置；R130-C2 改为加载真实实现）：
 * CodeLens 自己拿真实仓库配置跑一遍路径纪律。
 *
 * 用真实 server/config/mcp-servers.json，验证：
 *   1. 配置里写的是相对路径（不是硬编码绝对路径）；
 *   2. 真正调用 mcp-path-discipline.ts 的 resolveServerEntryPaths 后，
 *      「该按路径解析」的 args 全部归一为绝对路径且在盘上真实存在；
 *   3. flag / URI 项逐字保留；换基 cwd 后每项仍是「原样」或「绝对路径」；
 *      声明了 cwd 的 server 与基 cwd 无关。
 *
 * R130-C2 修掉的三处假绿：
 *   a) 不再手工复算 isResolvableArg、不再只查源码里两个符号字符串 → 直接 import 真实模块按行为断言；
 *   b) exists 只判路径项（flag / URL 不再被 fs.existsSync 判假）；
 *   c) cwd 分支不再是死码，且计入 ok。
 *
 * 破坏验证：CODELENS_MCP_RESOLVER=docs/review/_r130_broken_resolver.mjs 时本脚本必须红。
 *
 * ROOT 口径与 docs/review 同批脚本一致：`--root=` 覆盖 || 仓库根（锚定 import.meta.url）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT_ARG = process.argv.find((a) => a.startsWith('--root='));
const ROOT = ROOT_ARG ? path.resolve(ROOT_ARG.slice('--root='.length)) : path.resolve(HERE, '../..');
const SERVER = path.join(ROOT, 'server');
const cfgPath = path.join(SERVER, 'config', 'mcp-servers.json');
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));

const resolverPath = process.env.CODELENS_MCP_RESOLVER
  ? path.resolve(ROOT, process.env.CODELENS_MCP_RESOLVER)
  : path.join(SERVER, 'src/services/mcp/mcp-path-discipline.ts');

const fail = (msg) => {
  console.log(`FAIL 自用验用：${msg}`);
  process.exit(1);
};

let resolveServerEntryPaths;
let classifyMcpArg;
let resolveSpawnEntry;
try {
  ({ resolveServerEntryPaths, classifyMcpArg, resolveSpawnEntry } = await import(pathToFileURL(resolverPath).href));
} catch (e) {
  fail(`无法加载解析器 ${resolverPath}：${e.message}`);
}
if (typeof resolveServerEntryPaths !== 'function') fail(`解析器未导出 resolveServerEntryPaths：${resolverPath}`);
if (typeof classifyMcpArg !== 'function') fail(`解析器未导出 classifyMcpArg（路径项分类单点）：${resolverPath}`);
if (typeof resolveSpawnEntry !== 'function') fail(`解析器未导出 resolveSpawnEntry（spawn 接线点）：${resolverPath}`);

const base = path.resolve(SERVER);
const altBase = path.resolve(ROOT, 'subdir/elsewhere');
const absolutePathsInConfig = [];
const violations = [];
const servers = [];

for (const s of cfg.servers) {
  const rawArgs = Array.isArray(s.args) ? s.args : [];
  const entry = { command: s.command, args: rawArgs, env: s.env ?? {}, cwd: s.cwd };
  const resolved = resolveServerEntryPaths(entry, base);
  const alt = resolveServerEntryPaths(entry, altBase);

  const pathIdx = rawArgs.map((a, i) => (classifyMcpArg(a) === 'path' ? i : -1)).filter((i) => i >= 0);
  const verbatimIdx = rawArgs.map((a, i) => (classifyMcpArg(a) === 'path' ? -1 : i)).filter((i) => i >= 0);

  const exists = pathIdx.map((i) => fs.existsSync(resolved.args[i]));
  for (const i of pathIdx) {
    if (!path.isAbsolute(resolved.args[i])) violations.push(`${s.id}:args[${i}] 未归一为绝对路径: ${resolved.args[i]}`);
    if (!fs.existsSync(resolved.args[i])) violations.push(`${s.id}:args[${i}] 解析后不存在: ${resolved.args[i]}`);
  }
  for (const i of verbatimIdx) {
    if (resolved.args[i] !== rawArgs[i]) violations.push(`${s.id}:args[${i}] 非路径项被改写: ${rawArgs[i]} -> ${resolved.args[i]}`);
  }
  alt.args.forEach((a, i) => {
    if (a !== rawArgs[i] && !path.isAbsolute(a)) violations.push(`${s.id}:args[${i}] 换 cwd 后既非原样也非绝对: ${a}`);
  });
  const sameAcrossCwd = JSON.stringify(alt.args) === JSON.stringify(resolved.args);
  // 声明了绝对 cwd 的 server，结果必须与基 cwd 无关；声明相对 cwd 时按 base 解析、随 base 变化属设计语义。
  const cwdIndependent = s.cwd && path.isAbsolute(s.cwd) ? sameAcrossCwd : null;
  if (s.cwd && resolved.cwd !== path.resolve(base, s.cwd)) violations.push(`${s.id}: 声明 cwd 解析结果异常 -> ${resolved.cwd}`);
  if (cwdIndependent === false) violations.push(`${s.id}: 声明了绝对 cwd 但解析结果随基 cwd 漂移`);

  servers.push({
    id: s.id,
    rawArgs,
    resolvedArgs: resolved.args,
    exists,
    allExist: exists.every(Boolean),
    cwdDeclared: Boolean(s.cwd),
    cwdIndependent,
  });
  for (const a of rawArgs) if (path.isAbsolute(a)) absolutePathsInConfig.push(`${s.id}:${a}`);
  for (const [k, v] of Object.entries(s.env ?? {})) {
    if (path.isAbsolute(String(v))) absolutePathsInConfig.push(`${s.id}:env.${k}`);
  }
}

// 接线判定：不再读源码找子串，而是直接以夹具调用真实 spawn 入口（resolveSpawnEntry）看行为。
const spawnFixture = resolveSpawnEntry(
  { command: 'node', args: ['--stdio', 'rel/x.cjs'], env: { KB_FILE: 'rel/kb.json', FLAG: '1' }, cwd: path.resolve(base) },
  () => ({ PATH: 'scrubbed' }),
  { SECRET: 'must-not-leak' },
  base,
);
const wiring = {
  spawnEntryBehavior:
    spawnFixture.args[0] === '--stdio' &&
    spawnFixture.args[1] === path.resolve(base, 'rel/x.cjs') &&
    spawnFixture.env.KB_FILE === path.resolve(base, 'rel/kb.json') &&
    spawnFixture.env.FLAG === '1' &&
    spawnFixture.env.PATH === 'scrubbed' &&
    spawnFixture.env.SECRET === undefined,
};
if (!wiring.spawnEntryBehavior) violations.push('接线: resolveSpawnEntry 行为不符合契约（相对路径未归一 / flag 被改 / env 合并异常）');

// 合成样例：scheme / flag=值 / 裸 flag 原样保留，显式相对路径前缀才归一。
const schemeSample2 = resolveServerEntryPaths(
  { command: 'node', args: ['node:fs', 'mailto:a@b.c', '--flag=./x', '--accept=text/html', '--stdio'], env: {} },
  base,
);
const schemeExpected2 = ['node:fs', 'mailto:a@b.c', `--flag=${path.resolve(base, 'x')}`, '--accept=text/html', '--stdio'];
if (JSON.stringify(schemeSample2.args) !== JSON.stringify(schemeExpected2)) {
  violations.push(`契约样例: scheme/flag 样例不符 -> ${JSON.stringify(schemeSample2.args)}`);
}

// 契约样例：真实配置里没有 flag，补一条对照，保证「退回 path.resolve(cwd, arg)」会被打红。
const sample = resolveServerEntryPaths({ command: 'node', args: ['--stdio', 'mcp-servers/codelens-knowledge-mcp.cjs'], env: {} }, base);
if (sample.args[0] !== '--stdio') violations.push(`契约样例: flag 被改写 -> ${sample.args[0]}`);
if (sample.args[1] !== path.resolve(base, 'mcp-servers/codelens-knowledge-mcp.cjs')) violations.push(`契约样例: 相对路径未归一 -> ${sample.args[1]}`);

// R131-C2：声明了绝对 cwd 的 server，解析结果必须与基 cwd 无关（真实配置没有 cwd，用合成样例走一遍该分支）；
// 声明相对 cwd 时按「base/cwd」解析——换 base 本来就会变，但仍须归一到各自 base 下。
const cwdEntry = { command: 'node', args: ['--stdio', 'x.cjs'], env: { KB: 'kb.json' }, cwd: path.resolve(base, 'sub') };
const c1 = resolveServerEntryPaths(cwdEntry, base);
const c2 = resolveServerEntryPaths(cwdEntry, altBase);
if (c1.cwd !== c2.cwd || c1.cwd !== path.resolve(base, 'sub')) violations.push(`契约样例: 声明绝对 cwd 的 server cwd 漂移 -> ${c1.cwd} / ${c2.cwd}`);
if (JSON.stringify(c1.args) !== JSON.stringify(c2.args)) violations.push(`契约样例: 声明绝对 cwd 的 server args 随基 cwd 漂移 -> ${JSON.stringify(c1.args)} / ${JSON.stringify(c2.args)}`);
if (JSON.stringify(c1.env) !== JSON.stringify(c2.env)) violations.push(`契约样例: 声明绝对 cwd 的 server env 随基 cwd 漂移`);
const relEntry = { command: 'node', args: ['--stdio', 'x.cjs'], env: {}, cwd: 'sub' };
const r1 = resolveServerEntryPaths(relEntry, base);
if (r1.cwd !== path.resolve(base, 'sub') || r1.args[1] !== path.resolve(base, 'sub', 'x.cjs')) {
  violations.push(`契约样例: 声明相对 cwd 的 server 未按 base/cwd 解析 -> ${r1.cwd} / ${JSON.stringify(r1.args)}`);
}

console.log(JSON.stringify({ resolver: resolverPath, configFile: cfgPath, servers, absolutePathsInConfig, wiring, violations }, null, 2));
const ok =
  violations.length === 0 &&
  absolutePathsInConfig.length === 0 &&
  wiring.spawnEntryBehavior &&
  servers.every((s) => s.allExist && s.cwdIndependent !== false);
console.log(ok ? 'PASS 自用验用：真实配置经真实解析器解析后全部存在，flag/URI 原样，且已接线' : 'FAIL 自用验用');
process.exit(ok ? 0 : 1);
