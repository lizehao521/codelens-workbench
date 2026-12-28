/**
 * 轮 110 · 诊断探针（只读）：gate-debt 台账 / manifest / coverage 读数的真实形状。
 * 目的：确认 R109-C2（`--coverage` 分母只算 blocking → P2/P3 未结回归无人计算覆盖度）。
 */
import { readFileSync } from 'node:fs';

const ledger = JSON.parse(readFileSync('docs/review/gate-debt.json', 'utf8'));
const manifest = JSON.parse(readFileSync('docs/review/repro/manifest.json', 'utf8'));

const items = Array.isArray(ledger.items) ? ledger.items : [];
const bySev = {};
for (const it of items) bySev[it.severity] = (bySev[it.severity] || 0) + 1;

const out = {
  ledger: {
    snapshotAt: ledger.snapshotAt,
    commit: ledger.commit,
    failOn: ledger.failOn,
    totals: ledger.totals,
    items: items.length,
    blocking: items.filter((i) => i.blocking).length,
    bySev,
  },
  manifest: {
    entries: Array.isArray(manifest.entries) ? manifest.entries.length : 'n/a',
    closed: Array.isArray(manifest.closed) ? manifest.closed.length : 'n/a',
  },
  nonBlockingKeyedCoverage: null,
};

// P2/P3（非 blocking）条目的 rule+file 键 → manifest 覆盖（entries ∪ closed）
const manKeys = new Map();
const key = (r, f) => `${r}@@${f}`;
for (const e of manifest.entries || []) {
  const s = e && e.spec;
  if (s && typeof s.rule === 'string' && typeof s.file === 'string') {
    manKeys.set(key(s.rule, s.file), (manKeys.get(key(s.rule, s.file)) || 0) + 1);
  }
}
const closedKeys = new Map();
for (const c of manifest.closed || []) {
  if (typeof c.rule === 'string' && typeof c.file === 'string') {
    closedKeys.set(key(c.rule, c.file), (closedKeys.get(key(c.rule, c.file)) || 0) + 1);
  }
}
const nonBlocking = items.filter((i) => !i.blocking);
const covEntry = nonBlocking.filter((i) => manKeys.has(key(i.rule, i.file))).length;
const covClosed = nonBlocking.filter((i) => closedKeys.has(key(i.rule, i.file))).length;
out.nonBlockingKeyedCoverage = {
  nonBlocking: nonBlocking.length,
  coveredByEntries: covEntry,
  coveredByClosed: covClosed,
  coveredEither: nonBlocking.filter((i) => manKeys.has(key(i.rule, i.file)) || closedKeys.has(key(i.rule, i.file))).length,
  ratio: nonBlocking.length ? Number((nonBlocking.filter((i) => manKeys.has(key(i.rule, i.file)) || closedKeys.has(key(i.rule, i.file))).length / nonBlocking.length).toFixed(4)) : null,
  closedInManifest: (manifest.closed || []).length,
  sampleUncovered: nonBlocking
    .filter((i) => !manKeys.has(key(i.rule, i.file)) && !closedKeys.has(key(i.rule, i.file)))
    .slice(0, 5)
    .map((i) => `${i.severity} ${i.rule} ${i.file} now=${i.now} delta=${i.delta}`),
};

console.log(JSON.stringify(out, null, 2));
