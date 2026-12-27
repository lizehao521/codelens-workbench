// 轮 97 探针：候选单事实面核查
//  R84-C1  : ToolErrorKind 值数
//  R88-C1' : writeScopeFor 形参名 vs gateWriteCall 已删字段名
//  R83-C5  : 工作区非白名单脏文件
//  R87-C3  : exec 相对路径 / cwd="" 被拒（权限侧，无法本侧验证）
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const out = [];

// --- R84-C1 ---
const ek = readFileSync('src/types/error-kind.ts', 'utf8');
const kinds = [...ek.matchAll(/^\s{2}([A-Z_]+):\s*'([a-z_]+)'/gm)].map((m) => m[2]);
out.push('R84-C1 ToolErrorKind 值数 = ' + kinds.length + ' -> ' + kinds.join(','));

// --- R88-C1' ---
const wg = readFileSync('src/services/agent/write-guard.ts', 'utf8');
const sig = wg.match(/export function writeScopeFor\(([\s\S]{0,300}?)\)\s*:\s*WriteGateVerdict/);
out.push('R88-C1 形参签名 = ' + (sig ? sig[1].replace(/\s+/g, ' ').trim() : 'NOT FOUND'));
const iface = wg.match(/export interface GateWriteCallInput \{([\s\S]*?)\n\}/);
const fields = iface ? [...iface[1].matchAll(/^\s{2}(\w+)\??:/gm)].map((m) => m[1]) : [];
out.push('GateWriteCallInput 字段 = ' + fields.join(','));
out.push('R88-C1 relPath 是否仍在接口 = ' + fields.includes('relPath'));
out.push('R88-C1 allowedPrefixes 是否仍在接口 = ' + fields.includes('allowedPrefixes'));
out.push('R88-C1 writeScopeFor 形参含 relPath = ' + (sig ? sig[1].includes('relPath') : false));
out.push('R88-C1 writeScopeFor 形参含 allowedPrefixes = ' + (sig ? sig[1].includes('allowedPrefixes') : false));

// --- writeScopeFor 生产调用点 ---
function walk(dir, hits) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    let st;
    try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) { walk(p, hits); continue; }
    if (!/\.(ts|tsx)$/.test(p)) continue;
    if (st.size > 900000) continue;
    let text;
    try { text = readFileSync(p, 'utf8'); } catch { continue; }
    text.split('\n').forEach((line, i) => {
      if (line.includes('writeScopeFor')) hits.push(`${p}:${i + 1}: ${line.trim().slice(0, 160)}`);
    });
  }
}
const prodHits = [];
walk('src', prodHits);
out.push('writeScopeFor 生产命中数 = ' + prodHits.length);
out.push(prodHits.join('\n'));

console.log(out.join('\n'));
