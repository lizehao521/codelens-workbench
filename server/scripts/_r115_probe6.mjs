/**
 * 轮 115 · 探针6（只读）：核实 mcp-servers.json 的绝对路径缺口是否真的已修。
 * 查 server/config/mcp-servers.json + mcp-config.store.ts 的路径解析。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const SERVER = process.cwd();
const cfgPath = path.join(SERVER, 'config', 'mcp-servers.json');
const out = { cfgPath, exists: existsSync(cfgPath) };
try { out.raw = readFileSync(cfgPath, 'utf8'); } catch (e) { out.err = String(e); }

const storePath = path.join(SERVER, 'src', 'services', 'mcp', 'mcp-config.store.ts');
out.storeExists = existsSync(storePath);
if (out.storeExists) {
  const src = readFileSync(storePath, 'utf8');
  out.storeHasAbsPathGuard = /absolute|isAbsolute|resolve\(/.test(src);
  out.storePathResolveLines = src.split('\n').map((l, i) => ({ i: i + 1, l })).filter((x) => /isAbsolute|resolve\(|MCP_CONFIG_PATH|args/.test(x.l)).slice(0, 40);
}

// 查 spawn 处
const mgr = path.join(SERVER, 'src', 'services', 'mcp', 'mcp-manager.service.ts');
if (existsSync(mgr)) {
  const src = readFileSync(mgr, 'utf8');
  out.managerSpawnLines = src.split('\n').map((l, i) => ({ i: i + 1, l })).filter((x) => /spawn|args|env|command|isAbsolute|resolve\(/.test(x.l)).slice(0, 40);
}

// 全仓搜硬编码 Windows 路径
function walk(dir, acc = []) {
  let ents = [];
  try { ents = readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of ents) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, acc);
    else if (/\.(ts|tsx|mjs|js|json)$/.test(e.name)) acc.push(p);
  }
  return acc;
}
const files = walk(path.join(SERVER, 'src')).concat(walk(path.join(SERVER, 'config'))).concat(walk(path.join(SERVER, 'scripts')));
const hardWin = [];
for (const f of files) {
  let src = '';
  try { src = readFileSync(f, 'utf8'); } catch { continue; }
  if (/[A-Za-z]:\\\\/.test(src)) hardWin.push(path.relative(SERVER, f));
}
out.hardWindowsPaths = hardWin;

console.log(JSON.stringify(out, null, 2));
