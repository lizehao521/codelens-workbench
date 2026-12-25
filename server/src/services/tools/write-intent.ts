/*
 * 写意图登记表（R4-B · v2.83.0）—— 执行器级写范围前置准入。
 *
 * 为什么需要这一层：
 *   R4-A 把写范围锁补进了 `tool.forge` 的五处写点，但那是**逐工具补**：每加一个会写盘的工具，
 *   就得记得再补一次，漏一个就是新洞（阶段-R4 报告 §2 的形态）。R4-B 把它改成**登记制**：
 *   凡 `category: 'file'` 的工具，都必须在这里声明「写不写、能不能从入参推出写目标」，
 *   由执行器在**调用 handler 之前**统一判一次。新增工具漏登记 → 判据 `write-intent.test.ts` 直接红。
 *
 * 三条安全约束（这是本层存在的理由，改动时不得违反）：
 *   ① **不改 jail 先于 scope 的顺序**：本层只做**词法**前置（不解析真实路径），
 *      `fs.write` 里 jail 之后的 `writeScopeFor` 仍是权威判定，本层只可能更早拒绝、绝不替代或放宽它；
 *   ② **绝对路径不进本层**：绝对路径落在 `allowedDirs`（沙箱外白名单目录）面，由既有 jail 逻辑处理；
 *   ③ **推不出写目标的写入工具（opaque）不得在无审批时放行**：声明了写范围的 run 用它 = 越界不可验证 → 拒。
 */
import path from 'node:path';
import type { ToolDefinition, ToolExecutionContext } from '../../types/tool.js';
import { writeScopeFor } from '../agent/write-guard.js';

/** 写意图：none=不写盘；argsPath=可从入参取出沙箱内相对写目标；opaque=目标在服务端计划里，入参推不出 */
export type WriteIntent =
  | { kind: 'none'; why: string }
  | { kind: 'argsPath'; why: string; extract: (args: Record<string, unknown>) => string[] }
  | { kind: 'opaque'; why: string };

const str = (v: unknown): string[] => (typeof v === 'string' && v.trim() ? [v] : []);

/**
 * 登记表（按 wireName）。**只登记离线可推的写目标**；推不出的写工具用 opaque，
 * 由审批兜底（见 §③）。
 */
export const WRITE_INTENTS: Readonly<Record<string, WriteIntent>> = {
  // ── 会写、且写目标可从入参取 ──
  fs_write: { kind: 'argsPath', why: '目标就是 args.path（沙箱内相对路径或 allowedDirs 绝对路径）', extract: (a) => str(a.path) },
  // ── 会写、但目标在服务端计划里（resultId / adaptPlanId 指向已存的合并计划）──
  code_merge: { kind: 'opaque', why: '写目标由 code.annotate 产出的 resultId 计划决定，入参里没有路径' },
  merge_adapt: { kind: 'opaque', why: '写目标由 fullstack.adapt 产出的 adaptPlanId 计划决定，入参里没有路径' },
  // ── 不写盘 ──
  fs_read: { kind: 'none', why: '只读工具，不产生写盘' },
  fs_glob: { kind: 'none', why: '只读工具，只列举路径' },
  fs_list: { kind: 'none', why: '只读工具，只列目录' },
  code_search: { kind: 'none', why: '只读工具，只检索代码' },
};

export interface WriteIntentVerdict {
  allowed: boolean;
  reason?: string;
  /** 供观测：opaque 放行时必须带这个标记，便于日志里一眼看出"这次没验证范围" */
  scopeUnverifiable?: boolean;
}

/**
 * 执行器级前置准入（纯函数，不触碰磁盘）。
 *
 * 未声明 `ctx.writeScope`（自由对话）→ 一律放行（向后兼容，与本项目其余写闸同口径）。
 */
export function preAdmitWriteIntent(
  definition: Pick<ToolDefinition, 'wireName' | 'category' | 'approvalMode'>,
  args: Record<string, unknown>,
  ctx: Pick<ToolExecutionContext, 'writeScope'>,
): WriteIntentVerdict {
  if (!ctx.writeScope) return { allowed: true };
  const intent = WRITE_INTENTS[definition.wireName];
  if (!intent || intent.kind === 'none') return { allowed: true };
  if (intent.kind === 'opaque') {
    // ③ 无审批的 opaque 写入：范围不可验证且没人把关 → 拒（fail-closed）
    if (definition.approvalMode === 'none') {
      return {
        allowed: false,
        reason: `NOT_RUN：${definition.wireName} 的写目标无法从入参推出（${intent.why}），而它没有审批闸；声明了写范围的 run 不得用它`,
      };
    }
    return { allowed: true, scopeUnverifiable: true };
  }
  for (const target of intent.extract(args)) {
    // ② 绝对路径交给既有 jail/allowedDirs 逻辑，本层不判
    if (path.isAbsolute(target)) continue;
    const verdict = writeScopeFor(target, ctx.writeScope.allow);
    if (!verdict.allowed) return { allowed: false, reason: verdict.reason };
  }
  return { allowed: true };
}

/** 判据用：所有 category:'file' 的工具必须已登记（新工具漏登记 → 红） */
export function missingWriteIntents(defs: readonly Pick<ToolDefinition, 'wireName' | 'category'>[]): string[] {
  return defs.filter((d) => d.category === 'file' && !WRITE_INTENTS[d.wireName]).map((d) => d.wireName);
}
