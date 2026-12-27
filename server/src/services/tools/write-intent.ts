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

/** 写意图：none=不写盘；argsPath=可从入参取出沙箱内相对写目标；opaque=目标在服务端计划里，入参推不出；
 *  internal=写盘发生在工具内部且已由工具自己按写范围自查（R4-A 的 scopeOutcome），本层只需知道"它写" */
export type WriteIntent =
  | { kind: 'none'; why: string }
  | { kind: 'argsPath'; why: string; extract: (args: Record<string, unknown>) => string[] }
  | { kind: 'opaque'; why: string }
  | { kind: 'internal'; why: string };

const str = (v: unknown): string[] => (typeof v === 'string' && v.trim() ? [v] : []);

/**
 * 登记表（按 wireName）。**只登记离线可推的写目标**；推不出的写工具用 opaque，
 * 由审批兜底（见 §③）。
 */
export const WRITE_INTENTS: Readonly<Record<string, WriteIntent>> = {
  // ── 会写、且写目标可从入参取 ──
  // R4-B′（v2.85.1）修红队 B-4：rename 的写入目标是 newPath，只抽 path 会让改名越界在本层漏判
  //（`fs.write` 内部 :263-266 仍会判 newPath，所以不是越界洞，只是"更早拒绝"没覆盖到）。
  fs_write: { kind: 'argsPath', why: '目标就是 args.path；rename 的目标是 args.newPath，两者都算写入点', extract: (a) => [...str(a.path), ...str(a.newPath)] },
  // ── 会写、但目标在服务端计划里（resultId / adaptPlanId 指向已存的合并计划）──
  code_merge: { kind: 'opaque', why: '写目标由 code.annotate 产出的 resultId 计划决定，入参里没有路径' },
  merge_adapt: { kind: 'opaque', why: '写目标由 fullstack.adapt 产出的 adaptPlanId 计划决定，入参里没有路径' },
  // ── 会写、但写点在工具内部且已自查（R4-B′ v2.85.1：compute 类写盘工具不再漏网）──
  tool_forge: { kind: 'internal', why: '五处写点（定义/晋升测试/版本/CHANGELOG/库副本）已在下沉 scopeOutcome 内自查写范围（R4-A）' },
  eval_propose: { kind: 'internal', why: '写点固定在沙箱外 data/eval-proposals，由 R4-A 边界判据钉死（不属沙箱内前缀管辖）' },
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
  // internal：工具内部已自查（R4-A），本层既不能再判一次（拿不到真实路径）也不该标 scopeUnverifiable
  if (!intent || intent.kind === 'none' || intent.kind === 'internal') return { allowed: true };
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
    const verdict = writeScopeFor(target, ctx.writeScope.allow, ctx.writeScope.auditLogPath);
    if (!verdict.allowed) return { allowed: false, reason: verdict.reason };
  }
  return { allowed: true };
}

/**
 * 消费 `scopeUnverifiable`（R4-B′ v2.85.1 修红队 B-2）。
 *
 * 红队原话：该标记只有「类型 / 置位 / 测试断言」三处，执行器、SSE、observation、审计都不读 —— 写了没人看。
 * 这里把它落进 `outcome.summary`：该字段进 `tool_result` SSE、进 `tool_calls.result_summary`（审计行）、
 * 也进模型看到的 observation，是三处真正被读到的位置。放在本模块而非执行器，是为让执行器零增长
 * （`file-size-ratchet` 对 executor.service.ts 上限 754 行，只许降不许升）。
 */
export function markScopeUnverified<T extends { summary: string }>(
  outcome: T,
  wireName: string,
  verdict: WriteIntentVerdict,
): T {
  if (!verdict.scopeUnverifiable) return outcome;
  return {
    ...outcome,
    summary: `[写范围不可验证] ${wireName} 的写目标无法从入参推出，已按审批闸放行（不是越界放行，是"无法预判"）。${outcome.summary}`,
  };
}

/**
 * 判据用：所有**会写盘**的工具必须已登记（新工具漏登记 → 红）。
 *
 * R4-B′（v2.85.1）修红队 B-1：原先只扫 `category==='file'`，`tool_forge` / `eval_propose`
 * 这类 `category:'compute'` 但确实写盘的工具完全漏网 —— 新加一个 compute 写盘工具不会报红。
 * 现在把「源码里出现写 API 的工具」作为第二个来源传进来（判据 `write-intent.test.ts` 静态扫描
 * `server/src/tools/builtin/*.tool.ts`），两个来源的并集都必须登记。
 */
export function missingWriteIntents(
  defs: readonly Pick<ToolDefinition, 'wireName' | 'category'>[],
  writeCapable: readonly string[] = [],
): string[] {
  const names = new Set<string>([
    ...defs.filter((d) => d.category === 'file').map((d) => d.wireName),
    ...writeCapable,
  ]);
  return [...names].filter((n) => !WRITE_INTENTS[n]);
}
