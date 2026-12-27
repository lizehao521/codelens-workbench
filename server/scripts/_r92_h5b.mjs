import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), '..');
const tests = path.join(ROOT, 'server/tests');
const files = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { walk(p); continue; }
    if (/\.test\.ts$/.test(e.name)) files.push(path.relative(ROOT, p).replace(/\\/g, '/'));
  }
};
walk(tests);

const importPat = /from ['"]([^'"]*services\/judge\/[^'"]+|\.\.\/\.\.\/src\/[^'"]+)['"]/;
const rows = [];
for (const f of files) {
  const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
  const imports = [...s.matchAll(/from ['"]([^'"]+)['"]/g)].map((m) => m[1]);
  rows.push({ f, imports });
}

const out = [];
out.push('### 环节判据候选（按 import 命中）');
const groups = {
  '派单': ['task-self-upgrade', 'seed-agent-loop', 'implement-task', 'dispatch-bridge', 'author-task'],
  '判据': ['services/judge/criteria', 'services/judge/summarize', 'services/judge/types', 'plan-admission'],
  '闸门': ['gate', 'write-scope', 'hard-gate', 'approval'],
  '账本': ['ledger', 'CAPABILITY', 'audit'],
  '调度': ['scheduler', 'self-upgrade-loop', 'rsi-tick', 'loop-service'],
  '工具调用': ['src/tools/builtin', 'smoke-harness', 'tools/index'],
};
for (const [k, keys] of Object.entries(groups)) {
  const hit = rows.filter((r) => r.imports.some((i) => keys.some((kk) => i.includes(kk))));
  out.push(k + ' : ' + hit.length + ' 文件 -> ' + hit.map((r) => r.f).join(', '));
}
console.log(out.join('\n'));
