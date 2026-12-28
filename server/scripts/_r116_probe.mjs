/**
 * 轮 116 · 诊断探针（只读）：对 backlog 四条候选做实测，供「影响面 × 风险 × 依赖」择优。
 *   A) R113-C2：defect-registrar.ts 私有 readBacklog() 真实调用方数（死代码？）
 *   B) R115-C2：缺口池 server/self-upgrade/backlog.json items[] 是否仍有 open 且 agentActionable
 *   C) R115-C3：新建条目边界——writeToBacklog 新建含 actionable 缺陷的条目，status 仍是 candidate？
 *   D) 探针 116-C：writeToBacklog 回执与磁盘真实字节是否一致（写盘失败时是否仍宣称已登记）
 * 运行：node scripts/_r116_probe.mjs（cwd=server）
 */
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const SERVER = process.cwd();
const ROOT = path.resolve(SERVER, '..');

function walk(dir, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === 'dist' || ent.name === '.git') continue;
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, acc);
    else if (/\.(ts|tsx|mjs|js)$/.test(ent.name)) acc.push(p);
  }
  return acc;
}

const out = {};

// ── A) 私有 readBacklog() 调用方 ──
const srcFiles = walk(path.join(SERVER, 'src')).concat(walk(path.join(SERVER, 'scripts')));
const readBacklogCallSites = [];
for (const f of srcFiles) {
  let src = '';
  try { src = readFileSync(f, 'utf8'); } catch { continue; }
  // 排除 readBacklogFrom（另一个符号）
  const re = /(?<![\w.])readBacklog\s*\(/g;
  const hits = [];
  let m;
  while ((m = re.exec(src)) !== null) {
    const line = src.slice(0, m.index).split('\n').length;
    hits.push(line);
  }
  if (hits.length > 0) readBacklogCallSites.push({ file: path.relative(SERVER, f), lines: hits });
}
out.A = { readBacklogCallSites };

// ── B) 缺口池 open 条目 ──
const gapPoolPath = path.join(SERVER, 'self-upgrade', 'backlog.json');
let gapPool = null;
try { gapPool = JSON.parse(readFileSync(gapPoolPath, 'utf8')); } catch { gapPool = null; }
const items = Array.isArray(gapPool?.items) ? gapPool.items : [];
const openItems = items.filter((it) => it && (it.status === 'open' || it.status === 'candidate'));
out.B = {
  exists: existsSync(gapPoolPath),
  items: items.length,
  openCount: openItems.length,
  openSamples: openItems.slice(0, 5).map((it) => ({
    id: it.id, title: it.title, status: it.status, agentActionable: it.agentActionable,
  })),
};

// ── C) 新建条目边界（R115-C3）──
const dir = mkdtempSync(path.join(tmpdir(), 'r116-probe-'));
const backlogPath = path.join(dir, 'backlog.json');
writeFileSync(backlogPath, JSON.stringify({ entries: [] }, null, 2) + '\n', 'utf8');
const { writeToBacklog, promoteAgentActionable } = await import('../src/services/rsi/defect-registrar.ts');

const d1 = {
  id: 'p-new-a', source: 'error', severity: 'high', symptom: 'new actionable', location: 'run',
  evidence: 'E: new', agentActionable: true, at: 100, dedupKey: 'probe:new:actionable',
};
writeToBacklog([d1], backlogPath);
const afterNew = JSON.parse(readFileSync(backlogPath, 'utf8')).entries;
out.C = {
  entries: afterNew.length,
  statusAfterNew: afterNew[0]?.status,
  hasActionable: (afterNew[0]?.defects ?? []).some((d) => d.agentActionable),
  // 再并入一个非 actionable 的（同 dedupKey）→ 状态是否被重新评估
};
const d2 = { ...d1, id: 'p-new-b', agentActionable: false, at: 101 };
writeToBacklog([d2], backlogPath);
const afterMerge2 = JSON.parse(readFileSync(backlogPath, 'utf8')).entries;
out.C.statusAfterMergeNonActionable = afterMerge2[0]?.status;
const promoted = promoteAgentActionable(backlogPath);
out.C.promotedBySeparateCall = promoted;
out.C.statusAfterPromote = JSON.parse(readFileSync(backlogPath, 'utf8')).entries[0]?.status;

// ── D) 回执 vs 磁盘真实字节（写盘失败场景）──
// 把 backlogPath 指到一个「父路径是文件」的位置 → mkdirSync 失败 → writeBacklogAtomic 返回 false
const blocker = path.join(dir, 'blocker.txt');
writeFileSync(blocker, 'x', 'utf8');
const impossible = path.join(blocker, 'sub', 'backlog.json');
let receipt = null;
let threw = null;
try {
  receipt = writeToBacklog([{ ...d1, id: 'p-fail', dedupKey: 'probe:write-fail' }], impossible);
} catch (e) {
  threw = e instanceof Error ? e.message : String(e);
}
out.D = {
  impossiblePath: impossible,
  receipt,
  receiptLength: Array.isArray(receipt) ? receipt.length : null,
  threw,
  diskExists: existsSync(impossible),
};

// ── E) promoteAgentActionable 回执一致性（对照，已知一致）──
out.E = {
  note: 'promoteAgentActionable 写盘失败返回 false（R114 前已修，见 defect-registrar.ts）',
};

console.log(JSON.stringify(out, null, 1));
rmSync(dir, { recursive: true, force: true });
