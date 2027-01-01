/**
 * 阻塞项登记账的纯函数层（R142-C1 · 重新进化第二轮阶段③ · attribution=human）。
 *
 * 为什么要有它：B→A→C 与阶段① 的 UNEXEC 散落在多份结论文档与主日志，缺「如何恢复、
 * 由谁恢复、用什么命令复检」的集中可追踪账。本层只做「解析登记文本 + 判定格式/枚举/
 * 恢复纪律」，不读盘、不 process.exit、无副作用；口径与 defects.jsonl / deferred-queue.md
 * 不重叠（那两处判缺陷负债与到期队列，本账只判阻塞-恢复条件）。
 */
export const REGISTER_PATH = 'docs/review/blocked-register.md';

/** 阻塞类型枚举（七类口径，收紧为任务书列出的 6 类 + permission）。 */
export const BLOCK_TYPES = ['target_missing', 'not_yet_due', 'permission', 'network', 'local_config', 'external_value'];

/** 每条必填字段（状态只允许 blocked / recovered）。 */
export const REQUIRED_FIELDS = ['阻塞类型', '关联单号', '证据（真实读数）', '恢复条件', '复检命令', '责任方', '状态'];
export const STATUSES = ['blocked', 'recovered'];

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * 解析登记文本为条目数组（按 `## <id> · 标题` 分节，字段行 `- 键: 值`）。
 * @returns {Array<{ id: string, title: string, fields: Record<string, string> }>}
 */
export function parseRegister(text) {
  const out = [];
  let cur = null;
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const head = /^##\s+([A-Za-z0-9][\w-]*)(?:\s*[·\u00b7]\s*(.*))?$/.exec(raw.trim());
    if (head) {
      cur = { id: head[1], title: (head[2] ?? '').trim(), fields: {} };
      out.push(cur);
      continue;
    }
    if (/^#{1,2}\s/.test(raw.trim())) {
      cur = null;
      continue;
    }
    if (!cur) continue;
    const f = /^[-*]\s*([^:：]+?)\s*[:：]\s*(.*)$/.exec(raw.trim());
    if (f) cur.fields[f[1].trim()] = f[2].trim();
  }
  return out;
}

/**
 * 判定登记文本是否合规。返回纯数据（可 JSON.stringify 稳定复算）。
 * @returns {{ ok: boolean, total: number, problems: string[], entries: Array<{id:string,type:string,status:string}> }}
 */
export function checkBlockedRegisterText(text) {
  const entries = parseRegister(text);
  const problems = [];
  const total = entries.length;
  if (total === 0) {
    problems.push('空账本：0 条阻塞项不算通过（反假绿：没有登记不等于没有阻塞）');
    return { ok: false, total, problems, entries: [] };
  }

  // 重复 id
  const counts = new Map();
  for (const e of entries) counts.set(e.id, (counts.get(e.id) ?? 0) + 1);
  for (const [id, n] of counts) if (n > 1) problems.push(`id 重复：${id}（${n} 次）`);

  for (const e of entries) {
    const missing = REQUIRED_FIELDS.filter((k) => !e.fields[k] || !e.fields[k].trim());
    if (missing.length) problems.push(`${e.id} 缺字段：${missing.join('、')}`);
    const type = e.fields['阻塞类型'] ?? '';
    if (type && !BLOCK_TYPES.includes(type)) {
      problems.push(`${e.id} 阻塞类型非法：${type}（允许 ${BLOCK_TYPES.join('/')}）`);
    }
    const status = e.fields['状态'] ?? '';
    if (status && !STATUSES.includes(status)) {
      problems.push(`${e.id} 状态非法：${status}（允许 ${STATUSES.join('/')}）`);
    }
    const readout = (e.fields['复检读数'] ?? '').trim();
    const date = (e.fields['复检日期'] ?? '').trim();
    if (status === 'recovered') {
      const lack = [];
      if (!readout) lack.push('复检读数');
      if (!date) lack.push('复检日期');
      else if (!ISO_DATE_RE.test(date)) lack.push('复检日期(Y-M-D)');
      if (lack.length) problems.push(`${e.id} 已恢复但未复检（缺 ${lack.join('/')}，悬空状态不允许）`);
    } else if (status === 'blocked' && readout) {
      problems.push(`${e.id} 状态=blocked 却预填复检读数（未恢复不得预填恢复结果）`);
    }
  }
  return { ok: problems.length === 0, total, problems, entries: entries.map((e) => ({ id: e.id, type: e.fields['阻塞类型'] ?? '', status: e.fields['状态'] ?? '' })) };
}

/** 汇总文本（无时间戳、无绝对路径，同输入逐字节一致）。 */
export function summarize(result) {
  const typeCounts = {};
  const statusCounts = {};
  for (const e of result.entries) {
    typeCounts[e.type] = (typeCounts[e.type] ?? 0) + 1;
    statusCounts[e.status] = (statusCounts[e.status] ?? 0) + 1;
  }
  const types = Object.keys(typeCounts).sort().map((k) => `${k} ${typeCounts[k]}`).join(' / ') || '—';
  const statuses = Object.keys(statusCounts).sort().map((k) => `${k} ${statusCounts[k]}`).join(' / ') || '—';
  return `${result.total} 条 · 类型 ${types} · ${statuses}`;
}
