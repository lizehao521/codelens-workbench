/**
 * R123-C1 自用探针：用**真实** server/config/mcp-servers.json 验证接线等价。
 *
 * 自用回路：CodeLens 自己的 MCP 连接器（知识库检索）—— spawn 入口。
 * 探针读真实配置 → resolveSpawnEntry → 断言 args/env 的相对路径已解析为绝对路径，
 * 且解析后文件存在（跨环境不漂移）。
 */
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const modPath = pathToFileURL(path.join(ROOT, 'server/src/services/mcp/mcp-path-discipline.ts')).href;
const { resolveSpawnEntry } = await import(modPath);

const CONFIG = path.join(ROOT, 'server/config/mcp-servers.json');
const parsed = JSON.parse(readFileSync(CONFIG, 'utf8'));
// 真实 spawn 的进程 cwd 是 server/（服务启动目录），探针照此对齐
const SERVER_CWD = path.join(ROOT, 'server');
const servers = parsed.servers ?? [];
const scrub = (env) => {
  const out = {};
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) continue;
    if (/(^|[_-])(key|token|secret|password|auth|credential)([_-]|$)/i.test(k)) continue;
    out[k] = v;
  }
  return out;
};

let pass = 0;
let fail = 0;
for (const s of servers) {
  const entry = resolveSpawnEntry(s, scrub, {}, SERVER_CWD);
  const argAbs = entry.args.filter((a) => path.isAbsolute(a)).length;
  const argTotal = entry.args.length;
  console.log(`[${s.id}] args ${argAbs}/${argTotal} 绝对 | cwd=${entry.cwd}`);
  for (const a of entry.args) {
    if (path.isAbsolute(a) && /\.(cjs|mjs|js)$/.test(a)) {
      const ok = existsSync(a);
      console.log(`  arg ${ok ? 'EXISTS' : 'MISSING'} ${a}`);
      if (ok) pass += 1; else fail += 1;
    }
  }
  if (argAbs !== argTotal) { console.log(`  FAIL 有相对 args 未解析`); fail += 1; }
}
console.log(`RESULT ${pass} pass / ${fail} fail`);
process.exit(fail === 0 ? 0 : 1);
