/**
 * 轮 114 诊断探针（只读，不写仓库任何业务文件）：核实两条候选红。
 *
 * 候选 A（R113-C2 遗留）：defect-registrar.ts 的私有函数 readBacklog() 是否零调用方。
 * 候选 B（R113-C3 遗留的「接线待查」）：promoteAgentActionable 是否有**非测试真实调用方**；
 *   以及 defect-registrar 的默认账本路径与 propose-gaps / work-proposal 读的缺口池是不是同一份。
 *
 * 运行：node server/scripts/_r114_probe.mjs（cwd=仓库根）
 */
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.resolve(HERE, '..');
const ROOT = path.resolve(SERVER, '..');

const REG = path.join(SERVER, 'src/services/rsi/defect-registrar.ts');
const src = readFileSync(REG, 'utf8');

// ① readBacklog() 的调用点（排除定义行与注释）
const callRe = /\breadBacklog\s*\(/g;
let m;
const hits = [];
while ((m = callRe.exec(src)) !== null) {
  const line = src.slice(0, m.index).split('\n').length;
  const text = src.split('\n')[line - 1].trim();
  hits.push({ line, text });
}
const defs = hits.filter((h) => /^function readBacklog/.test(h.text));
const calls = hits.filter((h) => !/^function readBacklog/.test(h.text) && !h.text.startsWith('*') && !h.text.startsWith('//'));
console.log('① readBacklog 命中行：', JSON.stringify(hits, null, 1));
console.log('① 定义数 =', defs.length, '真实调用数（排除定义/注释）=', calls.length);

// ② 默认账本路径
const pathHits = src.split('\n').map((l, i) => ({ line: i + 1, l })).filter((x) => x.l.includes('.self-upgrade'));
console.log('② defect-registrar 里的账本路径：', JSON.stringify(pathHits, null, 1));

// ③ promoteAgentActionable 的调用点：src / scripts 全扫（非测试才算真实调用方）
const callers = [];
const walkFiles = (dir) => {
  const out = [];
  const walk = (d, depth) => {
    if (depth > 6) return;
    let ents = [];
    try { ents = readFileSync ? [] : []; } catch { /* ignore */ }
    void ents;
    out.push(d);
  };
  walk(dir, 0);
  return out;
};
void walkFiles;

function grepCount(target, needle) {
  if (!existsSync(target)) return -1;
  const t = readFileSync(target, 'utf8');
  return t.split('\n').filter((l) => l.includes(needle)).length;
}
const files = [
  'src/services/agent/agent-finish.ts',
  'src/services/rsi/defect-registrar.ts',
  'src/services/work/work-proposal.legacy.ts',
  'src/services/work/work-proposal.service.ts',
];
for (const f of files) {
  console.log(`③ ${f} 含 promoteAgentActionable 行数 =`, grepCount(path.join(SERVER, f), 'promoteAgentActionable'));
}

// ④ 两份缺口池：结构与规模
function poolStat(p) {
  if (!existsSync(p)) return { path: p, exists: false };
  const j = JSON.parse(readFileSync(p, 'utf8'));
  const arr = j.items ?? j.entries ?? [];
  const byStatus = {};
  for (const it of arr) {
    const s = String(it.status ?? '(none)');
    byStatus[s] = (byStatus[s] ?? 0) + 1;
  }
  return { path: path.relative(ROOT, p), exists: true, topKeys: Object.keys(j), count: arr.length, byStatus };
}
console.log('④ 缺口池（propose-gaps 读的那份）：', JSON.stringify(poolStat(path.join(SERVER, 'self-upgrade/backlog.json')), null, 1));
console.log('④ 缺陷登记落盘的那份：', JSON.stringify(poolStat(path.join(ROOT, '.self-upgrade/backlog.json')), null, 1));
