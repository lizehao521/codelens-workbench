/**
 * 片8：缺陷登记闸——外循环 run 收尾自动扫描「系统没拦住的问题」，登记成内循环新题候选。
 *
 * 内外循环咬合的输入（燃料来源）：外循环每次 run 结束，本模块扫 RunState 的
 * errors / degradedSlots / rejected tools / uncaught 异常，生成结构化缺陷记录，
 * 写入 backlog 候选池（status=candidate），与既有 backlog 去重后并入。
 *
 * 设计约束：
 * - 纯函数为主：scanRunForDefects 只吃 RunStateData，不碰 fs/db（便于单测）。
 * - 失败可降级：写 backlog 失败不阻断主流程（catch 住 warn）。
 * - 行为有 trace：每次登记写一条 span（调用方负责）。
 * - 缺省零回归：仅在 run 收尾时调用，不影响既有 run 行为。
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RunStateData } from '../../types/run-state.js';
import { readBacklogFrom, withBacklogLock, writeBacklogAtomic } from './backlog-store.js';

const SERVER = fileURLToPath(new URL('../../..', import.meta.url));

/**
 * 默认账本路径（**调用期**求值，不是模块加载期常量）。
 *
 * 为什么必须调用期求值：`CODELENS_DEFECT_BACKLOG` 是给判据 / 自用验用注入临时账本用的，
 * 而 vitest 会在测试文件 `import` 之后才设 env —— 若路径在模块加载期就固化成常量，
 * 注入永远不生效，判据只能写生产账本（`.self-upgrade/`，禁写区）或读到空账本。
 * 缺省（env 未设）仍是生产路径，生产行为不变。
 */
function productionBacklogPath(): string {
  return path.resolve(SERVER, '..', '.self-upgrade', 'backlog.json');
}

function defaultBacklogPath(): string {
  const override = process.env.CODELENS_DEFECT_BACKLOG;
  return override && override.length > 0 ? override : productionBacklogPath();
}

/**
 * R127-C2（来源 round126 backlog R126-C2 系）：测试进程禁写生产账本。
 *
 * 实测根因：全量回归 / e2e 用例用 `upstreamTimeoutMs: 1000` + `fake.listen(0)` 的
 * 本地假上游（每次一个随机端口）制造超时，run 收尾时缺陷登记闸把**生产默认路径**
 * 的账本当目标 —— 一次全量回归就往 `.self-upgrade/backlog.json` 灌一批
 * 「在 1s 内没有响应（127.0.0.1:<随机端口>）」的假 agent_actionable 缺陷
 * （账本取证：336 条，334 个互不相同的端口，全部命中 1s 特征）。
 * 判据/自用验用必须注入 `CODELENS_DEFECT_BACKLOG` 或显式传 backlogPath；
 * 两者皆无且目标是生产默认路径 → 跳过并留痕。生产进程（非测试）行为不变。
 */
export function isTestProcessLedgerSkip(
  backlogPath: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const isTest = env.NODE_ENV === 'test' || env.VITEST !== undefined;
  const hasOverride = typeof env.CODELENS_DEFECT_BACKLOG === 'string' && env.CODELENS_DEFECT_BACKLOG.length > 0;
  return isTest && !hasOverride && path.resolve(backlogPath) === productionBacklogPath();
}

// ── 缺陷类型 ──

export type DefectSource = 'error' | 'degraded_slot' | 'rejected_tool' | 'uncaught';
export type DefectSeverity = 'critical' | 'high' | 'medium' | 'low';

export interface DefectRecord {
  id: string;
  source: DefectSource;
  severity: DefectSeverity;
  /** 一句话现象描述。 */
  symptom: string;
  /** 位置：文件路径 / 工具名 / 槽位名。 */
  location: string;
  /** 原始错误码或降级原因。 */
  evidence: string;
  /** 是否 Agent 可自动处理（true=喂给 Agent，false=推给人）。 */
  agentActionable: boolean;
  /** 产生时间戳（ms epoch）。 */
  at: number;
  /** 来源 run 的 traceId（回查用）。 */
  traceId?: string;
  /** 去重键：同一场景并入既有条目。 */
  dedupKey: string;
}

export interface BacklogEntry {
  id: string;
  status: 'candidate' | 'agent_actionable' | 'human_only' | 'done';
  defects: DefectRecord[];
  createdAt: number;
  updatedAt: number;
}

export interface BacklogFile {
  entries: BacklogEntry[];
}

/** 生成去重键：source + location + evidence 摘要。 */
function dedupKey(source: DefectSource, location: string, evidence: string): string {
  const ev = evidence.replace(/\s+/g, ' ').slice(0, 80);
  return `${source}:${location}:${ev}`;
}

/** 生成稳定 id（时间戳 + 序号哈希）。 */
function genId(): string {
  return `defect-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * NEW40 B-6：agentActionable 策略内聚为纯函数，表驱动判据锁定，扫描分支不得各自硬编码。
 * 口径：仅「错误/超时」类可喂给 Agent 自动修；降级（需人配 Key/Provider）、
 * 安全网关拦截（拦对了，只需人关注）、进程级致命（必须人修）一律推给人。
 */
export function isAgentActionable(source: DefectSource, errorKind?: string): boolean {
  if (source === 'error') return errorKind === 'error' || errorKind === 'timeout';
  return false;
}

// ── 扫描：RunState → 缺陷列表 ──

export interface ScanResult {
  defects: DefectRecord[];
  /** 扫描统计（供 trace）。 */
  stats: { errors: number; degradedSlots: number; rejectedTools: number; uncaught: number };
}

/**
 * 扫描一次 run 的 RunState，提取「系统没拦住的问题」。
 *
 * 扫什么：
 * 1. errors：RunState.errors 里的 error/timeout/degraded 条目——上游错误、降级触发
 * 2. degradedSlots：RunState.degradedSlots——槽位降级（Refine/Reasoner 不可用）
 * 3. rejectedTools：RunState.tools 里 status='rejected'——安全网关拦截的越界调用
 * 4. uncaught：进程级 recordFatal 读数 > 0（通过 getFatalStats 注入）
 */
export function scanRunForDefects(
  runState: RunStateData,
  opts: { uncaughtCount?: number; traceId?: string } = {},
): ScanResult {
  const defects: DefectRecord[] = [];

  // 1. errors
  for (const err of runState.errors ?? []) {
    const severity: DefectSeverity = err.kind === 'error' ? 'high' : err.kind === 'timeout' ? 'high' : 'medium';
    defects.push({
      id: genId(),
      source: 'error',
      severity,
      symptom: `Run 错误: ${err.message.slice(0, 100)}`,
      location: 'run',
      evidence: `${err.code}: ${err.message.slice(0, 120)}`,
      agentActionable: isAgentActionable('error', err.kind),
      at: err.at,
      traceId: opts.traceId,
      dedupKey: dedupKey('error', 'run', `${err.code}: ${err.message}`),
    });
  }

  // 2. degradedSlots
  for (const ds of runState.degradedSlots ?? []) {
    defects.push({
      id: genId(),
      source: 'degraded_slot',
      severity: 'medium',
      symptom: `槽位 ${ds.slot} 降级: ${ds.reason}`,
      location: ds.slot,
      evidence: ds.reason,
      agentActionable: isAgentActionable('degraded_slot'), // 降级通常需人配置 Key/Provider
      at: runState.startedAt,
      traceId: opts.traceId,
      dedupKey: dedupKey('degraded_slot', ds.slot, ds.reason),
    });
  }

  // 3. rejectedTools（安全网关拦截的越界调用 = 系统没拦住的问题的反面——系统拦住了，但需登记）
  for (const tool of runState.tools ?? []) {
    if (tool.status !== 'rejected') continue;
    defects.push({
      id: genId(),
      source: 'rejected_tool',
      severity: 'low',
      symptom: `工具 ${tool.name} 被安全网关拒绝`,
      location: tool.name,
      evidence: tool.errorCode ?? 'rejected',
      agentActionable: isAgentActionable('rejected_tool'), // 安全网关拦截是正确行为，登记为「需关注」而非「需修」
      at: tool.startedAt,
      traceId: opts.traceId,
      dedupKey: dedupKey('rejected_tool', tool.name, tool.errorCode ?? 'rejected'),
    });
  }

  // 4. uncaught（进程级致命错误）
  if ((opts.uncaughtCount ?? 0) > 0) {
    defects.push({
      id: genId(),
      source: 'uncaught',
      severity: 'critical',
      symptom: `进程级致命错误 ${opts.uncaughtCount} 次`,
      location: 'process',
      evidence: `uncaught=${opts.uncaughtCount}`,
      agentActionable: isAgentActionable('uncaught'), // 进程级问题必须人修
      at: Date.now(),
      traceId: opts.traceId,
      dedupKey: dedupKey('uncaught', 'process', String(opts.uncaughtCount)),
    });
  }

  const stats = {
    errors: (runState.errors ?? []).length,
    degradedSlots: (runState.degradedSlots ?? []).length,
    rejectedTools: (runState.tools ?? []).filter((t) => t.status === 'rejected').length,
    uncaught: opts.uncaughtCount ?? 0,
  };

  return { defects, stats };
}

// ── Backlog 读写 ──

/** 读默认路径的 backlog。委托 readBacklogFrom，避免两份解析逻辑各自漂移。 */
function readBacklog(): BacklogFile {
  return readBacklogFrom(defaultBacklogPath());
}

/**
 * 把缺陷写入 backlog（去重后并入既有条目或新建 candidate）。
 * 返回写入的条目 id 列表（供 trace）。
 */
export function writeToBacklog(
  defects: DefectRecord[],
  backlogPath: string = defaultBacklogPath(),
): string[] {
  if (defects.length === 0) return [];
  if (isTestProcessLedgerSkip(backlogPath)) {
    console.warn(`[defect-registrar] writeToBacklog 跳过生产账本（测试进程未注入 CODELENS_DEFECT_BACKLOG）: ${backlogPath}`);
    return [];
  }
  // FIX(H)：整个 read→改→write 在锁内串行，避免并发收尾相互覆盖丢记录。
  return withBacklogLock(backlogPath, () => {
    const backlog = readBacklogFrom(backlogPath);
    const now = Date.now();
    const written: string[] = [];

    for (const defect of defects) {
      // 去重：同一 dedupKey 的既有条目
      const existing = backlog.entries.find((e) =>
        e.defects.some((d) => d.dedupKey === defect.dedupKey),
      );
      if (existing) {
        // 并入既有条目的实战栏；同一 defect 只并一次，按时间排序合并（并发下顺序稳定）
        if (!existing.defects.some((d) => d.id === defect.id)) {
          existing.defects.push(defect);
          existing.defects.sort((a, b) => a.at - b.at);
        }
        existing.updatedAt = Math.max(existing.updatedAt, now);
        written.push(existing.id);
        // R115-C1 / R116-C1：并入后必须重新评估状态——条目里可能刚出现 agentActionable=true 的缺陷，
        // 而 status 仍是 candidate（状态是「一次性快照」而非不变式）。不重新评估就会留下
        // 「状态与事实不一致」的条目：账本说它是候选，内容说它可喂给 Agent。
        //
        // R116-C1 修正：转正判据只看**本次并入的缺陷**（`defect`），不看条目里已有的事实。
        // 原来写 `existing.defects.some(d => d.agentActionable)` 会扫到**新建条目**里的
        // actionable 缺陷——那是既有契约（新建条目永不转正，由 promoteAgentActionable 负责），
        // 于是再并入一条**非 actionable** 缺陷也会把条目无条件转正（状态谎报，且
        // promoteAgentActionable 只处理 candidate，再也看不见它）。
        // 实测见 `scripts/_r116_probe.mjs` C 段；判据见 promote-source-invariant.test.ts。
        if (existing.status === 'candidate' && defect.agentActionable) {
          existing.status = 'agent_actionable';
        }
      } else {
        // 新建 candidate 条目（**不**在此转正：新建时转正会改变 writeToBacklog 的既有契约，
        // 由 promoteAgentActionable 负责——见 R114-C1 接线与 defect-registrar.test.ts 的断言。
        // R115-C1 只修「并入后状态与事实不一致」这一条路径。）
        const entry: BacklogEntry = {
          id: `backlog-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          status: 'candidate',
          defects: [defect],
          createdAt: now,
          updatedAt: now,
        };
        backlog.entries.push(entry);
        written.push(entry.id);
      }
    }

    if (!writeBacklogAtomic(backlogPath, backlog, 'backlog')) return [];
    return written;
  }, {
    // R117-C1：等锁超时 = 无锁 RMW（并发下后写者用旧快照覆写 → 丢条）→ 放弃本次登记。
    onLockTimeout: () => { throw new Error(`writeToBacklog 等锁超时，放弃本次登记: ${backlogPath}`); },
  });
}

/**
 * 转正：把 candidate 条目中 agentActionable=true 的缺陷提升为 agent_actionable。
 * 复用 propose-gaps 流程的语义（此处只改 status，不跑完整验证）。
 *
 * R113-C1：整段「读 → 改 → 写」走与 writeToBacklog **同一把跨进程锁**
 * （withBacklogLock）—— 原来在锁外做 RMW，两个 run 并发收尾时后写者会用旧快照
 * 整体覆写，把先写者刚登记的缺陷静默丢弃（账本丢条）。
 */
export function promoteAgentActionable(
  backlogPath: string = defaultBacklogPath(),
): number | false {
  if (isTestProcessLedgerSkip(backlogPath)) {
    console.warn(`[defect-registrar] promoteAgentActionable 跳过生产账本（测试进程未注入 CODELENS_DEFECT_BACKLOG）: ${backlogPath}`);
    return 0;
  }
  return withBacklogLock(backlogPath, () => {
    const backlog = readBacklogFrom(backlogPath);
    let promoted = 0;
    for (const entry of backlog.entries) {
      if (entry.status !== 'candidate') continue;
      const hasAgentActionable = entry.defects.some((d) => d.agentActionable);
      if (hasAgentActionable) {
        entry.status = 'agent_actionable';
        entry.updatedAt = Date.now();
        promoted++;
      }
    }
    if (promoted === 0) return 0;

    // 写盘失败不得再宣称已转正（返回 false），回执必须与磁盘真实字节一致。
    if (!writeBacklogAtomic(backlogPath, backlog, 'promoteAgentActionable')) return false;
    return promoted;
  }, {
    // R117-C1：同 writeToBacklog —— 等锁超时 = 无锁 RMW → 放弃本次转正。
    onLockTimeout: () => { throw new Error(`promoteAgentActionable 等锁超时，放弃本次转正: ${backlogPath}`); },
  });
}
