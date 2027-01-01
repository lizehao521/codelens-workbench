/**
 * 需求侧闭环纯函数层（R143-C1 · attribution=human）。
 *
 * 与 R141-C1 check-target-preflight（能不能做）互补：本层判「需不需要」。
 * NO_NEED 四类：gap 已结 / 已阻塞未恢复 / 已延期未到期 / 靶区已被既有判据覆盖。
 * 无副作用、不读盘；同输入逐字节稳定。
 */

const dayMs = 86_400_000;
const isoDay = (s) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s) ? Date.parse(s.slice(0, 10)) : NaN);

/**
 * append-only 账本折叠（R148-T1）：同 id 后写覆盖前写——核销/更新以新行追加在末尾，不改写任何历史行。
 * 返回按 id 的最新记录（保持首次出现顺序）；无 id 的记录原样保留、不参与合并。
 * @param {Array<{id?:string}>} records
 */
export function foldGapRecords(records = []) {
  const slots = [];
  const indexById = new Map();
  for (const r of records || []) {
    const id = r && typeof r.id === 'string' ? r.id : '';
    if (id && indexById.has(id)) {
      slots[indexById.get(id)] = r;
      continue;
    }
    if (id) indexById.set(id, slots.length);
    slots.push(r);
  }
  return slots;
}

/**
 * 取 CAPABILITY-LEDGER 最近一次扫描日期（R148-T2）：账本约定「历史扫描段保留 + 新扫描段追加在末尾」，
 * 因此取**最后一次**「最近扫描：**YYYY-MM-DD」匹配（旧实现取第一次 → 永远停在 2026-12-24）。
 * @param {string} text
 */
export function lastLedgerScanDate(text) {
  const all = [...String(text || '').matchAll(/最近扫描：\*\*(\d{4}-\d{2}-\d{2})/g)];
  return all.length ? all[all.length - 1][1] : '';
}

/**
 * 对单个候选立项做需求侧判定。
 * @param {{id?:string, gap_id?:string, target?:string}} c
 * @param {{gaps?:Array, blocked?:Array, deferred?:Array, criteria?:string[], today?:string}} ctx
 * @returns {{decision:'NEEDED'|'NO_NEED'|'UNKNOWN', reason:string, evidence:string}}
 */
export function assessNecessity(c, ctx = {}) {
  const gaps = foldGapRecords(ctx.gaps || []);
  const blocked = ctx.blocked || [];
  const deferred = ctx.deferred || [];
  const criteria = ctx.criteria || [];
  const today = ctx.today || '';
  const gap = gaps.find((g) => g.id === c.gap_id);

  if (gap && (gap.status === 'verified' || gap.status === 'resolved')) {
    return { decision: 'NO_NEED', reason: `gap_resolved:${gap.status}`, evidence: `gap ${gap.id} 已 ${gap.status}` };
  }
  const blk = blocked.find((b) => b.gap_id === c.gap_id && b.status === 'blocked');
  if (blk) {
    return { decision: 'NO_NEED', reason: 'blocked', evidence: `已登记阻塞 ${blk.id}，未到恢复条件` };
  }
  const def = deferred.find((d) => d.gap_id === c.gap_id && d.status === 'deferred'
    && Number.isFinite(isoDay(d.recheck_date)) && Number.isFinite(isoDay(today))
    && isoDay(d.recheck_date) > isoDay(today));
  if (def) {
    return { decision: 'NO_NEED', reason: 'not_yet_due', evidence: `已延期至 ${def.recheck_date} > today=${today}` };
  }
  if (c.target && criteria.includes(c.target)) {
    return { decision: 'NO_NEED', reason: 'covered', evidence: `靶区已有判据覆盖：${c.target}` };
  }
  if (gap && gap.status === 'open') {
    return { decision: 'NEEDED', reason: 'open_gap', evidence: `gap ${gap.id} 仍 open 且无阻塞/覆盖` };
  }
  return { decision: 'UNKNOWN', reason: 'insufficient_evidence', evidence: `gap=${c.gap_id || '(none)'} 无可用需求侧证据` };
}

/** 需求侧快照（可复算读数；不臆断 H1/H5 达标）。 */
export function demandSnapshot(ctx = {}) {
  const gaps = foldGapRecords(ctx.gaps || []);
  const open = gaps.filter((g) => g.status === 'open');
  const latest = open.map((g) => isoDay(g.at)).filter(Number.isFinite).sort((a, b) => b - a)[0];
  const today = isoDay(ctx.today) || Date.now();
  return {
    totalGaps: gaps.length,
    openGaps: open.length,
    stagnantDays: Number.isFinite(latest) ? Math.max(0, Math.floor((today - latest) / dayMs)) : 0,
    blockedCount: (ctx.blocked || []).filter((b) => b.status === 'blocked').length,
    deferredCount: (ctx.deferred || []).filter((d) => d.status === 'deferred').length,
    gates: ctx.gates || {},
  };
}
