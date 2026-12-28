/**
 * 轮 115 · 诊断探针（只读）：对 backlog 三条候选做实测，供「影响面 × 风险 × 依赖」择优。
 *   A) R114-C3：缺口池 server/self-upgrade/backlog.json(items[]) 与
 *      缺陷账本 .self-upgrade/backlog.json(entries[]) —— 是否真的互不相通
 *   B) R113-C2：defect-registrar.ts 私有 readBacklog() 真实调用方数
 *   C) R112-C2：gate-debt-cli 行为探针（导出/子命令可达性）
 * 运行：node scripts/_r115_probe.mjs（cwd=server）
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const SERVER = process.cwd();
const ROOT = path.resolve(SERVER, '..');

function readJsonSafe(p) {
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch (e) {
    return { __err: e instanceof Error ? e.message : String(e) };
  }
}

const out = {};

// ── A) 双账本 ──
const gapPoolPath = path.join(SERVER, 'self-upgrade', 'backlog.json');
const defectLedgerPath = path.join(ROOT, '.self-upgrade', 'backlog.json');
const gapPool = readJsonSafe(gapPoolPath);
const defectLedger = readJsonSafe(defectLedgerPath);
out.A = {
  gapPoolExists: existsSync(gapPoolPath),
  gapPoolKeys: gapPool && typeof gapPool === 'object' ? Object.keys(gapPool) : null,
  gapPoolItems: Array.isArray(gapPool.items) ? gapPool.items.length : null,
  gapPoolSample: Array.isArray(gapPool.items) ? gapPool.items.slice(0, 2) : null,
  defectLedgerExists: existsSync(defectLedgerPath),
  defectLedgerKeys: defectLedger && typeof defectLedger === 'object' ? Object.keys(defectLedger) : null,
  defectEntries: Array.isArray(defectLedger.entries) ? defectLedger.entries.length : null,
  defectStatuses: Array.isArray(defectLedger.entries)
    ? defectLedger.entries.reduce((acc, e) => {
        const s = e && e.status ? e.status : 'missing';
        acc[s] = (acc[s] || 0) + 1;
        return acc;
      }, {})
    : null,
  defectSample: Array.isArray(defectLedger.entries) ? defectLedger.entries.slice(0, 1) : null,
};

// ── B) readBacklog 真实调用方 ──
function walk(dir, acc = []) {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === 'dist' || ent.name === '.git') continue;
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, acc);
    else if (/\.(ts|tsx|mjs|js)$/.test(ent.name)) acc.push(p);
  }
  return acc;
}
const files = walk(path.join(SERVER, 'src')).concat(walk(path.join(SERVER, 'scripts')));
const readBacklogHits = [];
const proposeGapsHits = [];
const readBacklogFromHits = [];
for (const f of files) {
  let src = '';
  try { src = readFileSync(f, 'utf8'); } catch { continue; }
  const rel = path.relative(SERVER, f);
  if (/\breadBacklog\s*\(/.test(src)) readBacklogHits.push(rel);
  if (/propose-gaps|proposeGaps/.test(src)) proposeGapsHits.push(rel);
  if (/readBacklogFrom\s*\(/.test(src)) readBacklogFromHits.push(rel);
}
out.B = { readBacklogCallSites: readBacklogHits, proposeGapsRefs: proposeGapsHits, readBacklogFromCallSites: readBacklogFromHits };

// ── C) gate-debt-cli 可达性 ──
const gateDebtFiles = files.filter((f) => /gate-debt/i.test(path.basename(f)));
out.C = {
  gateDebtFiles: gateDebtFiles.map((f) => path.relative(SERVER, f)),
  gateDebtScripts: (() => {
    try {
      const pkg = JSON.parse(readFileSync(path.join(SERVER, 'package.json'), 'utf8'));
      return Object.keys(pkg.scripts || {}).filter((k) => /gate-debt/i.test(k) || /gate-debt/i.test(pkg.scripts[k] || ''));
    } catch { return null; }
  })(),
  rootScripts: (() => {
    try {
      const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
      return Object.keys(pkg.scripts || {}).filter((k) => /gate-debt/i.test(k) || /gate-debt/i.test(pkg.scripts[k] || ''));
    } catch { return null; }
  })(),
};

const slim = {
  A: {
    gapPoolKeys: out.A.gapPoolKeys,
    gapPoolItems: out.A.gapPoolItems,
    gapPoolStatuses: (() => {
      const m = {};
      for (const it of gapPool.items || []) {
        const s = it && it.status ? it.status : 'missing';
        m[s] = (m[s] || 0) + 1;
      }
      return m;
    })(),
    gapPoolFields: gapPool.items && gapPool.items[0] ? Object.keys(gapPool.items[0]) : null,
    defectLedgerKeys: out.A.defectLedgerKeys,
    defectEntries: out.A.defectEntries,
    defectStatuses: out.A.defectStatuses,
    defectFields: defectLedger.entries && defectLedger.entries[0] ? Object.keys(defectLedger.entries[0]) : null,
    defectFirstDefectFields:
      defectLedger.entries && defectLedger.entries[0] && defectLedger.entries[0].defects && defectLedger.entries[0].defects[0]
        ? Object.keys(defectLedger.entries[0].defects[0])
        : null,
  },
  B: out.B,
  C: out.C,
};
console.log(JSON.stringify(slim, null, 2));
