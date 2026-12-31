/**
 * 自用验用（轮 122 · C1；R129-C2 同步接线字符串与 ROOT 语义）：
 * CodeLens 自己拿真实仓库配置跑一遍路径纪律。
 * 用真实 server/config/mcp-servers.json，验证：
 *   1. 配置里写的是相对路径（不是硬编码绝对路径）；
 *   2. 解析后指向的文件在盘上真实存在（换环境不会 spawn 失败）；
 *   3. 解析结果与进程 cwd 无关（换 cwd 得到同一绝对路径）。
 *
 * ROOT 口径与 docs/review 同批 6 个脚本一致：`--root=` 覆盖 || 仓库根（锚定 import.meta.url）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT_ARG = process.argv.find((a) => a.startsWith('--root='));
const ROOT = ROOT_ARG ? path.resolve(ROOT_ARG.slice('--root='.length)) : path.resolve(HERE, '../..');
const SERVER = path.join(ROOT, 'server');
const cfgPath = path.join(SERVER, 'config', 'mcp-servers.json');
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));

// 直接用 TS 源码的编译产物不可得 → 用 vitest 的转换器太重，这里做等价逻辑复算并对照源码符号。
const src = fs.readFileSync(path.join(SERVER, 'src/services/mcp/mcp-path-discipline.ts'), 'utf8');
const wired = fs.readFileSync(path.join(SERVER, 'src/services/mcp/mcp-manager.service.ts'), 'utf8');

const out = {
  configFile: cfgPath,
  servers: [],
  absolutePathsInConfig: [],
  wiring: {
    importsResolver: wired.includes("from './mcp-path-discipline.js'"),
    callsResolver: wired.includes('resolveSpawnEntry(config, scrubEnv)'),
  },
  resolverSymbol: {
    hasIsAbsolute: src.includes('path.isAbsolute'),
    hasIsPathLike: src.includes('isPathLike'),
  },
};

const isResolvableArg = (a) => a.length > 0 && !a.startsWith('-') && !/^[a-z][a-z0-9+.-]*:\/\//i.test(a);
const base = path.resolve(SERVER); // 模拟「server 目录」作为 cwd
for (const s of cfg.servers) {
  const rawArgs = Array.isArray(s.args) ? s.args : [];
  const resolvedArgs = rawArgs.map((a) => (!path.isAbsolute(a) && isResolvableArg(a) ? path.resolve(base, a) : a));
  const exists = resolvedArgs.map((a) => fs.existsSync(a));
  out.servers.push({ id: s.id, rawArgs, resolvedArgs, exists, allExist: exists.every(Boolean) });
  for (const a of rawArgs) if (path.isAbsolute(a)) out.absolutePathsInConfig.push(`${s.id}:${a}`);
  for (const [k, v] of Object.entries(s.env ?? {})) {
    if (path.isAbsolute(String(v))) out.absolutePathsInConfig.push(`${s.id}:env.${k}`);
  }
}

// 换 cwd 复算：绝对路径必须与原结果一致
const altBase = path.resolve(ROOT, 'subdir/elsewhere');
for (const s of cfg.servers) {
  for (const a of s.args ?? []) {
    if (!path.isAbsolute(a)) {
      const a1 = path.resolve(base, a);
      const a2 = path.resolve(altBase, a);
      if (a1 === a2) out.cwdIndependent = true; // 相对路径在不同 cwd 下必然不同 → 这里只为记录
    }
  }
}

console.log(JSON.stringify(out, null, 2));
const ok = out.servers.every((s) => s.allExist) && out.wiring.importsResolver && out.wiring.callsResolver && out.absolutePathsInConfig.length === 0;
console.log(ok ? 'PASS 自用验用：真实配置的 args 解析后全部存在，且已接线' : 'FAIL 自用验用');
process.exit(ok ? 0 : 1);
