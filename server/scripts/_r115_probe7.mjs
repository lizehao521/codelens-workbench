/**
 * 轮 115 · 探针7（只读）：把缺口池里唯一 open 条目（mcp-config-absolute-path-drift）
 * 的原文与配置现状对照，判定它是否已修（若已修，应标 done —— 但 agentActionable
 * 仍为 true 会持续喂给 propose-gaps 的提议模型 → 假缺口）。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const SERVER = process.cwd();
const gap = JSON.parse(readFileSync(path.join(SERVER, 'self-upgrade', 'backlog.json'), 'utf8'));
const item = (gap.items ?? []).find((i) => i.id === 'mcp-config-absolute-path-drift');
console.log('=== 缺口池条目原文 ===');
console.log(JSON.stringify(item, null, 2));

console.log('=== 配置现状 ===');
console.log(readFileSync(path.join(SERVER, 'config', 'mcp-servers.json'), 'utf8'));

console.log('=== 探针6 结论复核：配置里是否含盘符路径 ===');
const raw = readFileSync(path.join(SERVER, 'config', 'mcp-servers.json'), 'utf8');
console.log('含盘符:', /[A-Za-z]:[\\/]/.test(raw));

console.log('=== MCP_CONFIG_PATH 在 store 里有没有被读 ===');
const store = readFileSync(path.join(SERVER, 'src', 'services', 'mcp', 'mcp-config.store.ts'), 'utf8');
console.log('store 里出现 MCP_CONFIG_PATH:', store.includes('MCP_CONFIG_PATH'));
console.log('store 里出现 process.env:', store.includes('process.env'));

console.log('=== 谁读 MCP_CONFIG_PATH ===');
import { readdirSync } from 'node:fs';
function walk(dir, acc = []) {
  let ents = [];
  try { ents = readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of ents) {
    if (e.name === 'node_modules' || e.name === 'dist') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, acc);
    else if (/\.(ts|tsx|mjs|js)$/.test(e.name)) acc.push(p);
  }
  return acc;
}
for (const f of walk(path.join(SERVER, 'src'))) {
  const s = readFileSync(f, 'utf8');
  if (s.includes('MCP_CONFIG_PATH')) console.log('  ', path.relative(SERVER, f));
}
