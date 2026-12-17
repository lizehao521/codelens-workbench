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

import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RunStateData } from '../../types/run-state.js';

const SERVER = fileURLToPath(new URL('../../..', import.meta.url));
const BACKLOG_PATH = path.resolve(SERVER, '..', '.self-upgrade', 'backlog.json');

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
  return readBacklogFrom(BACKLOG_PATH);
}

/**
 * 把缺陷写入 backlog（去重后并入既有条目或新建 candidate）。
 * 返回写入的条目 id 列表（供 trace）。
 */
export function writeToBacklog(
  defects: DefectRecord[],
  backlogPath: string = BACKLOG_PATH,
): string[] {
  if (defects.length === 0) return [];
  const backlog = readBacklogFrom(backlogPath);
  const now = Date.now();
  const written: string[] = [];

  for (const defect of defects) {
    // 去重：同一 dedupKey 的既有条目
    const existing = backlog.entries.find((e) =>
      e.defects.some((d) => d.dedupKey === defect.dedupKey),
    );
    if (existing) {
      // 并入既有条目的实战栏
      existing.defects.push(defect);
      existing.updatedAt = now;
      written.push(existing.id);
    } else {
      // 新建 candidate 条目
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

  // 原子写：先写同目录临时文件再 rename。直接 writeFileSync 到目标路径时，
  // 进程崩溃/磁盘满会留下截断的 JSON；readBacklogFrom 的 catch 会把它读成
  // { entries: [] }，整份历史静默清空。rename 在同一文件系统内是原子的，
  // 失败时目标文件保持旧内容不变。
  const tmpPath = `${backlogPath}.tmp-${process.pid}`;
  try {
    mkdirSync(path.dirname(backlogPath), { recursive: true });
    writeFileSync(tmpPath, JSON.stringify(backlog, null, 2) + '\n', 'utf8');
    renameSync(tmpPath, backlogPath);
  } catch (e) {
    // 写盘失败不阻断主流程，但**不得**再宣称已登记：
    // 回执必须与磁盘真实字节一致（否则审计面撒谎，与 S-5 同类）。
    console.warn('[defect-registrar] backlog 写入失败:', e instanceof Error ? e.message : e);
    try { if (existsSync(tmpPath)) rmSync(tmpPath); } catch { /* 清理失败不影响结论 */ }
    return [];
  }

  return written;
}

/** 从指定路径读 backlog（测试用）。 */
function readBacklogFrom(backlogPath: string): BacklogFile {
  if (!existsSync(backlogPath)) return { entries: [] };
  try {
    const raw = readFileSync(backlogPath, 'utf8');
    const parsed = JSON.parse(raw) as BacklogFile;
    return { entries: Array.isArray(parsed.entries) ? parsed.entries : [] };
  } catch {
    return { entries: [] };
  }
}

/**
 * 转正：把 candidate 条目中 agentActionable=true 的缺陷提升为 agent_actionable。
 * 复用 propose-gaps 流程的语义（此处只改 status，不跑完整验证）。
 */
export function promoteAgentActionable(
  backlogPath: string = BACKLOG_PATH,
): number | false {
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

  // 原子写：与 writeToBacklog 同款 tmp+rename。直接 writeFileSync 到目标路径时，
  // 崩溃/磁盘满会留下截断 JSON，readBacklogFrom 的 catch 会把它读成 { entries: [] }，
  // 整份 backlog 历史静默清空。写盘失败**不得**再宣称已转正（返回 false），
  // 回执必须与磁盘真实字节一致。
  const tmpPath = `${backlogPath}.tmp-${process.pid}`;
  try {
    mkdirSync(path.dirname(backlogPath), { recursive: true });
    writeFileSync(tmpPath, JSON.stringify(backlog, null, 2) + '\n', 'utf8');
    renameSync(tmpPath, backlogPath);
  } catch (e) {
    console.warn('[defect-registrar] promoteAgentActionable 写入失败:', e instanceof Error ? e.message : e);
    try { if (existsSync(tmpPath)) rmSync(tmpPath); } catch { /* 清理失败不影响结论 */ }
    return false;
  }

  return promoted;
}
