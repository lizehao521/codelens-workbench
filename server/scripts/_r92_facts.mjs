import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), '..');
const hits = [];
function walk(dir) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    if (e.name === 'node_modules' || e.name === '.git' || e.name === 'dist') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { walk(p); continue; }
    if (!/\.(ts|tsx|mjs|js|cjs)$/.test(e.name)) continue;
    if (e.name.startsWith('_r9')) continue;
    let src;
    try { src = fs.readFileSync(p, 'utf8'); } catch { continue; }
    const lines = src.split('\n');
    lines.forEach((ln, i) => {
      if (ln.includes('openRouterApiKey')) {
        hits.push({ file: path.relative(ROOT, p), line: i + 1, text: ln.trim().slice(0, 160) });
      }
    });
  }
}
walk(path.join(ROOT, 'server'));
walk(path.join(ROOT, 'scripts'));
walk(path.join(ROOT, 'client'));
console.log(JSON.stringify({ total: hits.length, hits }, null, 1));
