/**
 * 轮 115 · 探针3（只读）：缺陷账本 agent_actionable 条目有没有消费端。
 * 若「转正了却没人消费」= 账本只进不出（承接 R114-C1 的下一段）。
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const SERVER = process.cwd();
const ROOT = path.resolve(SERVER, '..');

function walk(dir, acc = []) {
  let ents = [];
  try { ents = readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of ents) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, acc);
    else if (/\.(ts|tsx|mjs|js)$/.test(e.name)) acc.push(p);
  }
  return acc;
}

const files = walk(path.join(SERVER, 'src')).concat(walk(path.join(SERVER, 'scripts')));
const hits = { agent_actionable: [], defectRegistrar: [], backlogJsonRead: [], promoteAgentActionable: [] };
for (const f of files) {
  let src = '';
  try { src = readFileSync(f, 'utf8'); } catch { continue; }
  const rel = path.relative(SERVER, f);
  if (src.includes('agent_actionable')) hits.agent_actionable.push(rel);
  if (src.includes('defect-registrar')) hits.defectRegistrar.push(rel);
  if (src.includes('.self-upgrade/backlog.json') || src.includes("'backlog.json'")) hits.backlogJsonRead.push(rel);
  if (/promoteAgentActionable\s*\(/.test(src)) hits.promoteAgentActionable.push(rel);
}
console.log(JSON.stringify(hits, null, 2));
console.log('ROOT=', ROOT);
