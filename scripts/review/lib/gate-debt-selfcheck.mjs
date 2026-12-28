/**
 * gate-debt-selfcheck.mjs — gate-debt 纯函数**行为**自检夹具（轮 112 · R112-C1）。
 *
 * 为什么存在（R111-C2 承接）：`gate-debt.mjs --check` 原先对 lib 的导出只做
 * `typeof === 'function'` 存在性检查。R111-C1 给 `buildDebtCoverage` 补了行为探针
 * （`checkDebtCoverageSelf`），但 `compareDebt` / `reconcileDebt` / `buildDebtHistory` /
 * `snapshotFileName` 四个把「债务是否在涨、历史趋势是否编造、文件名是否合法」决定
 * 下来的纯函数仍是**只验存在不验行为**。后果实测：把 reconcileDebt 的 `unchanged`
 * 恒写 true → 对账永远 0/0/0/0（永不漂移）、把 1 份快照编造 trend、删掉
 * snapshotFileName 的冒号/点替换，`--check` 依旧 exit 0 打印 [OK]。
 *
 * 约定（与 checkDebtCoverageSelf 同款）：
 *   - 每个函数返回 `problems[]`（空 = 通过），**可注入 impl** 做反向探针；
 *   - 夹具是合成的，不读真台账（自检必须只读、必须 hermetic）；
 *   - 只在 `--check` 里调用，不参与任何 gate / 台账口径判定。
 */
import { compareDebt, reconcileDebt, buildDebtHistory, snapshotFileName } from './gate-debt.mjs';

/** 2 条回归项的合成台账（rule+file 键；delta 决定 grown/shrunk）。 */
const debt = (rows) => ({
  items: rows.map(([rule, file, delta]) => ({ rule, file, severity: 'P1', base: 0, now: delta, delta, blocking: true })),
});

/**
 * compareDebt 行为自检：四类差异（added / grown / shrunk / cleared）各自计数，
 * 键 = rule+file（与 gate 同口径）；坏输入 → ok=false（不假装一致）。
 */
export function checkCompareSelf(impl = compareDebt) {
  const problems = [];
  const prev = debt([['R-grow', 'a.ts', 1], ['R-shrink', 'b.ts', 3], ['R-clear', 'c.ts', 1]]);
  const next = debt([['R-grow', 'a.ts', 2], ['R-shrink', 'b.ts', 1], ['R-new', 'd.ts', 1]]);
  const r = typeof impl === 'function' ? impl(prev, next) : null;
  const c = r && r.ok ? r.counts : null;
  if (!c) {
    problems.push('对账自检失败：compareDebt 对合法输入未返回 ok=true');
  } else {
    const want = { added: 1, grown: 1, shrunk: 1, cleared: 1 };
    for (const k of Object.keys(want)) {
      if (c[k] !== want[k]) problems.push(`对账自检失败：${k} 期望 ${want[k]} 实测 ${c[k]}（四类差异必须各自计数）`);
    }
    if (!Array.isArray(r.added) || r.added[0]?.rule !== 'R-new') problems.push('对账自检失败：added 未指向新增规则 R-new');
    if (!Array.isArray(r.cleared) || r.cleared[0]?.rule !== 'R-clear') problems.push('对账自检失败：cleared 未指向清零规则 R-clear');
  }
  const bad = typeof impl === 'function' ? impl(null, next) : null;
  if (!bad || bad.ok !== false) problems.push('对账自检失败：坏输入（prev=null）未返回 ok=false');
  return problems;
}

/**
 * reconcileDebt 行为自检：同份台账自对账 → unchanged=true 且 0/0/0/0；
 * 有变化 → unchanged=false（**恒 unchanged 的对账 = 永不漂移的假绿**）。
 */
export function checkReconcileSelf(impl = reconcileDebt) {
  const problems = [];
  if (typeof impl !== 'function') return ['只读对账自检失败：reconcileDebt 不是函数'];
  const same = debt([['R-a', 'a.ts', 2]]);
  const r1 = impl(same, same);
  if (!r1 || r1.ok !== true || r1.unchanged !== true) {
    problems.push(`只读对账自检失败：同份台账应 unchanged=true，实测 ok=${r1 && r1.ok} unchanged=${r1 && r1.unchanged}`);
  }
  if (!r1 || !r1.counts || r1.counts.added + r1.counts.grown + r1.counts.shrunk + r1.counts.cleared !== 0) {
    problems.push('只读对账自检失败：同份台账四类差异应全为 0（0/0/0/0）');
  }
  const changed = impl(same, debt([['R-b', 'b.ts', 1]]));
  if (!changed || changed.ok !== true || changed.unchanged !== false) {
    problems.push(`只读对账自检失败：有漂移应 unchanged=false，实测 unchanged=${changed && changed.unchanged}（恒 true = 对账永不报警）`);
  }
  return problems;
}

/**
 * buildDebtHistory 行为自检：单份快照 → trend=null（**不编造趋势**）；
 * 两份 → trend 按末份减首份；坏快照 → ok=false（不假装 0 趋势）。
 */
export function checkHistorySelf(impl = buildDebtHistory) {
  const problems = [];
  if (typeof impl !== 'function') return ['历史自检失败：buildDebtHistory 不是函数'];
  const one = { snapshotAt: '2026-01-01T00:00:00.000Z', totals: { regressions: 5, blocking: 1 }, items: [] };
  const two = { snapshotAt: '2026-01-02T00:00:00.000Z', totals: { regressions: 8, blocking: 3 }, items: [] };
  const r1 = impl([one]);
  if (!r1 || r1.ok !== true || !r1.history) {
    problems.push('历史自检失败：单份快照未返回 ok=true + history');
  } else {
    if (r1.history.count !== 1) problems.push(`历史自检失败：count 期望 1 实测 ${r1.history.count}`);
    if (r1.history.trend !== null) problems.push('历史自检失败：单份快照的 trend 必须为 null（不足 2 份不得编造趋势）');
  }
  const r2 = impl([one, two]);
  const t = r2 && r2.ok && r2.history ? r2.history.trend : null;
  if (!t) {
    problems.push('历史自检失败：两份快照未产出 trend');
  } else if (t.deltaRegressions !== 3 || t.deltaBlocking !== 2) {
    problems.push(`历史自检失败：trend 期望 +3/+2 实测 ${t.deltaRegressions}/${t.deltaBlocking}`);
  }
  const r3 = impl([{ snapshotAt: 'x' }]);
  if (!r3 || r3.ok !== false) problems.push('历史自检失败：坏快照（缺 items/totals）未返回 ok=false');
  return problems;
}

/**
 * snapshotFileName 行为自检：冒号与点必须替换成 `-`（Windows 文件名非法 +
 * 字典序可排），且同一 snapshotAt 必得同一文件名（快照 append-only 的幂等前提）。
 */
export function checkSnapshotNameSelf(impl = snapshotFileName) {
  const problems = [];
  if (typeof impl !== 'function') return ['快照文件名自检失败：snapshotFileName 不是函数'];
  const at = '2026-01-01T00:00:00.000Z';
  const got = impl({ snapshotAt: at });
  if (typeof got !== 'string' || !got) return ['快照文件名自检失败：未返回文件名字符串'];
  if (got.includes(':')) problems.push(`快照文件名自检失败：文件名含冒号（Windows 非法）：${got}`);
  if (got.slice(0, -5).includes('.')) problems.push(`快照文件名自检失败：主体含点号（未替换为 -）：${got}`);
  if (got !== '2026-01-01T00-00-00-000Z.json') problems.push(`快照文件名自检失败：期望 2026-01-01T00-00-00-000Z.json 实测 ${got}`);
  if (impl({ snapshotAt: at }) !== got) problems.push('快照文件名自检失败：同一 snapshotAt 两次调用结果不一致（不幂等）');
  return problems;
}

/** 4 个行为自检一次跑全（`--check` 的调用入口）。 */
export function runGateDebtSelfChecks() {
  return [
    ...checkCompareSelf(),
    ...checkReconcileSelf(),
    ...checkHistorySelf(),
    ...checkSnapshotNameSelf(),
  ];
}
