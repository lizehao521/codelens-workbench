/**
 * gate-debt.mjs — gate 债务台账（纯函数）· 轮 56 · R56-C2 · 对标差距 5。
 *
 * 差距（Sonar「risky releases 用数据替代轶事」+ Semgrep Autotriage「60% 积压下降」）：
 * `cross-review --gate` 已能产 `gate.regressions[]`（rule / severity / file / base /
 * now / delta），但只有 stdout 与一次性 JSON —— 没有台账、没有快照时间、没有轮次
 * 间对账。R55 实跑 91 回归 / 16 阻断，重跑还是同一行 stdout，「欠多少、比上轮多了
 * 少了」靠记忆。
 *
 * 本模块只做一件事：把 `--gate` 的 regressions **按 gate 自己的口径（rule+file）**
 * 聚成只读债务台账：totals / byRule / items（blocking 按 failOn 标记）+ 轮次间对账。
 *
 * 边界（不得越界）：
 *   - **只读**：不写 `scripts/review/review-baseline.json`（改基线 = 把存量回归合法化，
 *     须单独立辩论文档 —— 见偏好 `review-gate-baseline-debate`）；CLI 有护栏（exit 2）。
 *   - **不改 gate 口径**：台账消费报告，不参与 `cross-review --gate` 的通过/失败判定。
 *   - **不丢 / 不折叠**：聚簇只做汇总视图，items 逐条保留（rule+file 一行不删）。
 */
export const DEBT_SCHEMA = 'codelens-gate-debt/v1';
// R58-C3（差距 4 续）：项目级综合规则清单单一事实源 = repro-spec（不在本文件抄一份）。
import { UNSUPPORTED_RULES } from './repro-spec.mjs';
export const RECONCILE_SCHEMA = 'codelens-gate-debt-reconcile/v1';
export const COVERAGE_SCHEMA = 'codelens-debt-repro-coverage/v1';
export const HISTORY_SCHEMA = 'codelens-gate-debt-history/v1';

/** 报告 → 债务台账（纯函数）。`{ ok:true, debt }` 或 `{ ok:false, reason }`。 */
export function buildGateDebt(report, opts = {}) {
  const gate = report && typeof report === 'object' ? report.gate : null;
  if (!gate || typeof gate !== 'object' || !Array.isArray(gate.regressions)) return { ok: false, reason: 'no-gate' };
  const failOn = Array.isArray(gate.failOn) && gate.failOn.length
    ? gate.failOn.map((s) => String(s).toUpperCase())
    : ['P0', 'P1'];
  const items = gate.regressions.map((r) => {
    const severity = String(r.severity || 'P3').toUpperCase();
    return {
      rule: String(r.rule || ''),
      severity,
      file: String(r.file || ''),
      base: Number(r.base) || 0,
      now: Number(r.now) || 0,
      delta: Number(r.delta) || 0,
      blocking: failOn.includes(severity),
    };
  });
  items.sort(
    (a, b) =>
      Number(b.blocking) - Number(a.blocking) ||
      a.severity.localeCompare(b.severity) ||
      b.delta - a.delta ||
      a.rule.localeCompare(b.rule) ||
      a.file.localeCompare(b.file),
  );
  const bySeverity = {};
  for (const it of items) bySeverity[it.severity] = (bySeverity[it.severity] || 0) + 1;
  const ruleMap = new Map();
  for (const it of items) {
    const e = ruleMap.get(it.rule) || { rule: it.rule, severity: it.severity, count: 0, delta: 0, blocking: 0 };
    e.count += 1;
    e.delta += it.delta;
    if (it.blocking) e.blocking += 1;
    ruleMap.set(it.rule, e);
  }
  const byRule = [...ruleMap.values()].sort(
    (a, b) => b.blocking - a.blocking || b.count - a.count || a.rule.localeCompare(b.rule),
  );
  return {
    ok: true,
    debt: {
      schema: DEBT_SCHEMA,
      snapshotAt: opts.now || new Date().toISOString(),
      commit: String(report.commit || ''),
      branch: String(report.branch || ''),
      reportGeneratedAt: report.generatedAt || null,
      failOn,
      passed: !!gate.passed,
      totals: {
        regressions: items.length,
        blocking: items.filter((i) => i.blocking).length,
        bySeverity,
      },
      byRule,
      items,
    },
  };
}

/** 轮次间对账：以 (rule,file) 为键 → added / grown / shrunk / cleared 四类。 */
export function compareDebt(prev, next) {
  const p = prev && Array.isArray(prev.items) ? prev.items : null;
  const n = next && Array.isArray(next.items) ? next.items : null;
  if (!p || !n) return { ok: false, reason: 'bad-debt' };
  const key = (it) => `${it.rule}@@${it.file}`;
  const pm = new Map(p.map((it) => [key(it), it]));
  const nm = new Map(n.map((it) => [key(it), it]));
  const added = [];
  const grown = [];
  const shrunk = [];
  const cleared = [];
  for (const [k, it] of nm) {
    const was = pm.get(k);
    if (!was) added.push(it);
    else if (it.delta > was.delta) grown.push({ ...it, prevDelta: was.delta });
    else if (it.delta < was.delta) shrunk.push({ ...it, prevDelta: was.delta });
  }
  for (const [k, it] of pm) if (!nm.has(k)) cleared.push(it);
  return {
    ok: true,
    counts: { added: added.length, grown: grown.length, shrunk: shrunk.length, cleared: cleared.length },
    added,
    grown,
    shrunk,
    cleared,
  };
}

/**
 * 只读对账（R57-C1 · 差距 5 回看）：台账（上一份快照） vs 本轮 gate 读数。
 *
 * 与 compareDebt 同一口径（键 = rule+file，四类差异）；`unchanged` = 四类全 0。
 * **只读**：调用方（CLI `--reconcile`）不得写台账 —— 想刷新台账走 `--report --out`
 * （那是「生成新快照」，与「对账」是两件事）。
 */
export function reconcileDebt(ledger, next) {
  const c = compareDebt(ledger, next);
  if (!c.ok) return c;
  const total = c.counts.added + c.counts.grown + c.counts.shrunk + c.counts.cleared;
  return {
    ok: true,
    unchanged: total === 0,
    counts: c.counts,
    added: c.added,
    grown: c.grown,
    shrunk: c.shrunk,
    cleared: c.cleared,
  };
}

/**
 * 覆盖度（R57-C3 · 差距 4 续）：gate 债务 blocking 条目（rule+file）↔ 复现判据 manifest。
 *
 * 口径：
 *   - **覆盖 = manifest 里有同 (rule,file) 的 spec**（与 gate 的 rule+file 口径一致；
 *     行级不要求 —— 行号漂移时仍算覆盖，「仍红 / 漂移」由 `--verify` 回答）。
 *   - **只算 blocking**（debt.items[].blocking，与台账同口径）；uncovered 按 severity →
 *     now 降序 → rule → file 排序。
 *   - **stale** = manifest 键不在债务 items 里（债务只含 regression）—— 单列，不混进 uncovered。
 *   - ratio：blocking=0 → 1（无事可盖）；否则 covered/blocking（4 位小数）。
 *   - 可盖上限（R58-C3）：项目级综合规则（`UNSUPPORTED_RULES` 导入自 `repro-spec.mjs`）按设计不生成
 *     判据 → 单列 `unsupportedBlocking` / `coverable` / `coverableCovered` / `coverableRatio`。
 *   - 全量口径（R110-C1 · 承接 R109-C2）：blocking 分母在真台账 76 条回归 / blocking 0 时 `ratio` 恒 1；
 *     另加 `all*` 覆盖含非阻断全部未结回归 + `nonBlockingUncovered[]`，既有字段语义不动。
 */
export function buildDebtCoverage(debt, manifest, opts = {}) {
  const items = debt && Array.isArray(debt.items) ? debt.items : null;
  const entries = manifest && Array.isArray(manifest.entries) ? manifest.entries : null;
  if (!items) return { ok: false, reason: 'bad-debt' };
  if (!entries) return { ok: false, reason: 'bad-manifest' };
  const unsupportedRules = new Set(
    Array.isArray(opts.unsupportedRules) ? opts.unsupportedRules.map(String) : UNSUPPORTED_RULES,
  );
  const key = (rule, file) => `${rule}@@${file}`;
  const manKeys = new Map();
  for (const e of entries) {
    const s = e && typeof e === 'object' ? e.spec : null;
    if (!s || typeof s !== 'object') continue;
    if (typeof s.rule !== 'string' || typeof s.file !== 'string') continue;
    const k = key(s.rule, s.file);
    manKeys.set(k, (manKeys.get(k) || 0) + 1);
  }
  const blocking = items.filter((i) => i && i.blocking);
  const classify = (list) => {
    const cov = [];
    const uncov = [];
    let uns = 0;
    for (const it of list) {
      const k = key(it.rule, it.file);
      const unsupportedRule = unsupportedRules.has(String(it.rule));
      if (unsupportedRule) uns += 1;
      if (manKeys.has(k)) {
        cov.push({ rule: it.rule, severity: it.severity, file: it.file, now: Number(it.now) || 0, specs: manKeys.get(k), unsupportedRule });
      } else {
        uncov.push({ rule: it.rule, severity: it.severity, file: it.file, now: Number(it.now) || 0, delta: Number(it.delta) || 0, unsupportedRule });
      }
    }
    uncov.sort((a, b) => String(a.severity).localeCompare(String(b.severity)) || b.now - a.now || a.rule.localeCompare(b.rule) || a.file.localeCompare(b.file));
    return { covered: cov, uncovered: uncov, unsupported: uns };
  };
  const covB = classify(blocking);
  const covered = covB.covered;
  const uncovered = covB.uncovered;
  const unsupportedBlocking = covB.unsupported;
  const debtKeys = new Set(items.map((i) => key(i.rule, i.file)));
  const stale = [...manKeys.keys()].filter((k) => !debtKeys.has(k)).sort();
  const n = blocking.length;
  const coverable = n - unsupportedBlocking;
  const coverableCovered = covered.filter((c) => !c.unsupportedRule).length;
  // 全量口径（R110-C1）：分母 = 全部未结回归（含 P2/P3 非阻断），键口径仍 rule+file。
  // nonBlockingUncovered = 非阻断裸奔项（blocking 的裸奔已在 uncovered 里，不重复列）。
  const covA = classify(items);
  const all = items.length;
  const allUnsupported = covA.unsupported;
  const allCoverable = all - allUnsupported;
  const allCovered = covA.covered.length;
  const allCoverableCovered = covA.covered.filter((c) => !c.unsupportedRule).length;
  const nonBlockingUncovered = classify(items.filter((i) => i && !i.blocking)).uncovered;
  return {
    ok: true,
    coverage: {
      schema: COVERAGE_SCHEMA,
      totals: {
        blocking: n,
        covered: covered.length,
        uncovered: uncovered.length,
        ratio: n === 0 ? 1 : Number((covered.length / n).toFixed(4)),
        manifestEntries: entries.length,
        manifestKeys: manKeys.size,
        staleManifestKeys: stale.length,
        unsupportedBlocking,
        coverable,
        coverableCovered,
        coverableRatio: coverable === 0 ? 1 : Number((coverableCovered / coverable).toFixed(4)),
        allItems: all,
        allUnsupported,
        allCoverable,
        allCovered,
        allUncovered: covA.uncovered.length,
        allCoverableCovered,
        allRatio: all === 0 ? 1 : Number((allCovered / all).toFixed(4)),
        allCoverableRatio: allCoverable === 0 ? 1 : Number((allCoverableCovered / allCoverable).toFixed(4)),
      },
      covered,
      uncovered,
      nonBlockingUncovered,
      stale,
    },
  };
}

/**
 * 快照文件名（R58-C2 · 差距 19）：snapshotAt → `<时间戳>.json`。
 *
 * 冒号 / 点换 `-`（Windows 文件名非法 + 字典序可排）；缺 snapshotAt → 取当前时刻。
 */
export function snapshotFileName(debt) {
  const at = String((debt && debt.snapshotAt) || new Date().toISOString());
  return `${at.replace(/[:.]/g, '-')}.json`;
}

/**
 * 历史趋势（R58-C2 · 差距 19 · 只读纯函数）：snapshots[] → 纵向序列。
 *
 * 口径：
 *   - 每份快照都必须是 gate 债务台账（有 items 数组 + totals）——坏输入 ok=false（不假装 0 趋势）；
 *   - 序列按 snapshotAt 字典序（ISO 时间 = 可排）→ 逐快照 delta（首份 null）；
 *   - trend = 末份 − 首份（只有 1 份 → null，不编造趋势）；
 *   - **只读**：不改入参、不写盘。历史目录由 CLI `--snapshot`（append-only）维护。
 */
export function buildDebtHistory(snapshots) {
  if (!Array.isArray(snapshots)) return { ok: false, reason: 'bad-snapshots' };
  const rows = [];
  for (const s of snapshots) {
    if (!s || typeof s !== 'object' || !Array.isArray(s.items) || !s.totals || typeof s.totals !== 'object') {
      return { ok: false, reason: 'bad-snapshot' };
    }
    rows.push(s);
  }
  rows.sort((a, b) => String(a.snapshotAt || '').localeCompare(String(b.snapshotAt || '')));
  const series = rows.map((s, i) => {
    const prev = i > 0 ? rows[i - 1] : null;
    const regressions = Number(s.totals.regressions) || 0;
    const blocking = Number(s.totals.blocking) || 0;
    const pReg = prev ? Number(prev.totals.regressions) || 0 : 0;
    const pBlk = prev ? Number(prev.totals.blocking) || 0 : 0;
    return {
      snapshotAt: s.snapshotAt || null,
      commit: String(s.commit || ''),
      regressions,
      blocking,
      deltaRegressions: prev ? regressions - pReg : null,
      deltaBlocking: prev ? blocking - pBlk : null,
    };
  });
  const first = series[0] || null;
  const last = series[series.length - 1] || null;
  return {
    ok: true,
    history: {
      schema: HISTORY_SCHEMA,
      count: series.length,
      series,
      first,
      last,
      trend: first && last && series.length > 1
        ? { deltaRegressions: last.regressions - first.regressions, deltaBlocking: last.blocking - first.blocking }
        : null,
    },
  };
}
