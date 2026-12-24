/**
 * work-proposal 的既有扫描源（backlog-open / plan-active）。
 *
 * 从 work-proposal.service.ts 切出：service 顶到行数棘轮上界（300 行），新增源要另起文件；
 * 对外导出面不变 —— service 里再导出 scanBacklog / scanActivePlans / OPEN_BACKLOG_STATUSES
 * （测试从 service 导入 scanBacklog）。
 *
 * backlog-open 这一源在本文件里挂上「环境残留过滤」：条目先过 assessResidue，
 * 判为伪待办的（一次性环境事故 / 事故痕）不进候选（判据表见 work-proposal.residue.ts）。
 */

import { existsSync, readFileSync } from 'node:fs';
import type { Db } from '../../repositories/db.js';
import type { ProposalCandidate } from './work-proposal.service.js';
import { assessResidue } from './work-proposal.residue.js';


/**
 * backlog 里算「未收口」的状态。
 * 规格书写的是「status=open」；实际仓库数据用的是 candidate / agent_actionable / human_only / done，
 * 没有字面量 open。因此这里把 open 与「还没 done、也不是 human_only」的状态都视作待办：
 * 字面 open 兼容，真实账本能扫出东西。human_only/done 不算（前者人来做，后者已做）。
 */
export const OPEN_BACKLOG_STATUSES: readonly string[] = ['open', 'candidate', 'agent_actionable'];

interface RawBacklogEntry {
  id?: string;
  status?: string;
  updatedAt?: number;
  createdAt?: number;
  defects?: Array<{ symptom?: string; severity?: string; location?: string; source?: string }>;
}

export interface ScanBacklogOpts {
  /** 判过时用的「现在」毫秒（测试注入）；缺省 Date.now()。 */
  now?: number;
  /** 过时天数上界（缺省 STALE_DAYS）。 */
  staleDays?: number;
  /** 伪待办丢弃分（缺省 DROP_SCORE）。 */
  dropScore?: number;
}

/** job ①：backlog 里未收口的条目 → 候选提案（已剔除环境残留）。文件缺失/损坏 → 空列表（不报错）。 */
export function scanBacklog(backlogPath: string, opts: ScanBacklogOpts = {}): ProposalCandidate[] {
  if (!existsSync(backlogPath)) return [];
  let entries: RawBacklogEntry[];
  try {
    const parsed = JSON.parse(readFileSync(backlogPath, 'utf8')) as { entries?: RawBacklogEntry[] };
    entries = Array.isArray(parsed.entries) ? parsed.entries : [];
  } catch {
    return [];
  }
  const open = entries.filter((e) => typeof e.status === 'string' && OPEN_BACKLOG_STATUSES.includes(e.status));
  open.sort((a, b) => (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0) || String(a.id).localeCompare(String(b.id)));
  const at = opts.now ?? Date.now();
  const candidates: ProposalCandidate[] = [];
  for (const entry of open) {
    const count = entry.defects?.length ?? 0;
    const defect = entry.defects?.[0];
    const verdict = assessResidue(
      {
        symptom: defect?.symptom ?? null,
        defectsCount: count,
        hasLocation: Boolean(defect?.location),
        updatedAt: entry.updatedAt ?? null,
        createdAt: entry.createdAt ?? null,
      },
      { now: at, staleDays: opts.staleDays, dropScore: opts.dropScore },
    );
    if (verdict.residue) continue; // 伪待办：不进候选
    const symptom = (defect?.symptom ?? '待处理缺陷').replace(/\s+/g, ' ').slice(0, 80);
    const id = String(entry.id ?? 'unknown');
    candidates.push({
      source: 'backlog-open' as const,
      title: `backlog：${symptom} [${id}]`.slice(0, 200),
      why:
        `backlog 条目 ${id} 状态为 ${String(entry.status)}，累计 ${count} 条缺陷记录` +
        (defect?.location ? `（首个位于 ${defect.location}）` : '') +
        '。收敛该条目可减少同类失败的重发。',
    });
  }
  return candidates;
}

/** job ②：agent_plans 里非终态的计划 → 候选提案。 */
export function scanActivePlans(db: Db): ProposalCandidate[] {
  const rows = db.all<{ id: string; title: string; status: string; session_id: string }>(
    `SELECT id, title, status, session_id FROM agent_plans
      WHERE status IN ('draft', 'approved', 'running')
      ORDER BY updated_at DESC, id ASC`,
  );
  return rows.map((plan) => ({
    source: 'plan-active' as const,
    title: `计划：${(plan.title || '未命名计划').slice(0, 120)} [${plan.id}]`.slice(0, 200),
    why: `计划面板中的条目处于 ${plan.status}（会话 ${plan.session_id}）尚未收口，推进它可闭环该计划。`,
  }));
}