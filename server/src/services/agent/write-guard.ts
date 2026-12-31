/**
 * 写闸（write-guard）：异常收尾不自毁的第一道防线。
 *
 * 第三轮 RSI 的失败模式：context_full / circuit_open 收尾时，模型在
 * 上下文见顶的压力下仍然发出 fs.write，写出重复粘贴的函数体、孤立残片，
 * 把 5 个核心文件弄坏，且异常收尾没有自检机会。
 *
 * 本模块提供两条纯规则（无 IO、无状态，可直接单测）：
 *   1. `writeGateFor(occupancy, finishReason)` —— 接近上下文上限或已进入
 *      异常收尾原因时，拒绝新的文件写入，返回显式 NOT_RUN 原因。
 *   2. `firstSyntaxError(src, filePath)` —— 用 TypeScript 解析器做"只解析不执行"
 *      的语法闸，供"写入后自检、失败回滚"复用（与 code.check 同源）。
 *
 * 例外（R89-C1）：`writeScopeFor` 判越界时会**落一条审计账**（`appendServiceAudit`，
 * 事件 `write-scope-reject`）。这是本模块唯一的 IO 副作用，且记账失败不得让写闸崩
 * —— 观测是增强，不是依赖。`writeGateFor` / `gateWriteCall` / `firstSyntaxError`
 * 仍然是无 IO 纯函数。
 *
 * 设计取舍：
 *   - 闸门判定只看 occupancy 与 finishReason，不猜模型意图；宁可误拒一次
 *     写入（模型会收到明确 NOT_RUN 原因并改走其它工具），也不能在见顶
 *     时放行一段可能残缺的内容。
 *   - 语法闸只拦"解析级"错误（残片、重复函数体、未闭合括号），不做类型
 *     检查 —— 类型错误留给写入后的 type_check / 测试，避免把闸门做重。
 */

import path from 'node:path';
import ts from 'typescript';
import { evaluatePlanAdmission, type AdmissionItem } from '../plan/plan-admission.js';
import { appendServiceAudit } from '../rsi/service-audit-log.js';

/**
 * 接近上下文上限即落闸的阈值。刻意低于压缩触发线（0.75），留出一轮
 * 缓冲：0.75 以上模型还能正常工作一轮，0.90 以上上下文已基本见顶，
 * 此时再写文件极易产出残片。
 */
export const WRITE_GATE_OCCUPANCY = 0.9;

/** 会触发写闸的异常收尾原因（与 AgentFinishReason 对齐的子集）。 */
export const WRITE_GATE_FINISH_REASONS = new Set([
  'context_full', 'circuit_open', 'budget_exhausted', 'max_iterations',
  'aborted', 'stream_interrupted', 'stalled',
]);

export interface WriteGateVerdict {
  allowed: boolean;
  /** 拒绝时给模型的明确原因（NOT_RUN 语义），可直接回喂 observation。 */
  reason?: string;
}

/**
 * 判定一次文件写入是否放行。
 *
 * @param occupancy 当前上下文占用率（estimatedTokens / contextWindow，已 clamp）
 * @param finishReason 非空表示 run 已进入该收尾原因（异常收尾路径）
 */
export function writeGateFor(occupancy: number, finishReason?: string | null): WriteGateVerdict {
  if (finishReason && WRITE_GATE_FINISH_REASONS.has(finishReason)) {
    return {
      allowed: false,
      reason: `NOT_RUN：任务已进入收尾原因 ${finishReason}，停止新的文件写入，避免留下半截内容。请改用只读工具盘点现状，或直接输出收尾结论`,
    };
  }
  if (Number.isFinite(occupancy) && occupancy >= WRITE_GATE_OCCUPANCY) {
    return {
      allowed: false,
      reason: `NOT_RUN：上下文占用已达 ${(occupancy * 100).toFixed(1)}%（写闸阈值 ${(WRITE_GATE_OCCUPANCY * 100).toFixed(0)}%），停止新的文件写入，避免残片。请先输出阶段性结论，或改用只读工具`,
    };
  }
  return { allowed: true };
}

export interface SyntaxIssue {
  line: number;
  column: number;
  message: string;
}

function scriptKindForPath(filePath: string): ts.ScriptKind {
  const ext = filePath.slice(filePath.lastIndexOf('.')).toLowerCase();
  switch (ext) {
    case '.tsx':
      return ts.ScriptKind.TSX;
    case '.mts':
      return ts.ScriptKind.TS;
    case '.cts':
      return ts.ScriptKind.TS;
    case '.ts':
      return ts.ScriptKind.TS;
    default:
      return ts.ScriptKind.Unknown;
  }
}

/**
 * 只解析不执行的语法闸：返回首个 parse diagnostic，无错误返回 null。
 * 与 code.check.tool 的 inspectSyntax 同源，但抽成纯函数供写入后自检复用。
 */
export function firstSyntaxError(src: string, filePath: string): SyntaxIssue | null {
  const sourceFile = ts.createSourceFile(filePath, src, ts.ScriptTarget.Latest, true, scriptKindForPath(filePath));
  const diagnostics = (sourceFile as unknown as { parseDiagnostics?: readonly ts.Diagnostic[] }).parseDiagnostics;
  const diagnostic = diagnostics?.[0];
  if (!diagnostic) return null;
  const start = diagnostic.start;
  const position = start === undefined ? { line: 0, character: 0 } : sourceFile.getLineAndCharacterOfPosition(start);
  return {
    line: position.line + 1,
    column: position.character + 1,
    message: ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
  };
}

/** fs_write 的写操作集合：会改动磁盘，受写闸约束；读操作（fs_read/fs_list 等）不在此列，一律放行。 */
export const FS_WRITE_OPERATIONS = new Set(['create', 'overwrite', 'append', 'replace', 'purge', 'delete', 'rename']);

/**
 * 写范围锁（scope lock）：目标相对路径必须落在声明的前缀内，否则拒绝。
 *
 * 为什么引入：RSI 自进化在「修 file-size-ratchet 基线」时误改了 fence-diag /
 * coverage-floor 两个无关文件——写闸只防「异常收尾残片」，不防「任务范围偏移」。
 * 本函数把「范围」变成写闸的第三层：与 occupancy / finishReason 并列。
 *
 * 纯函数、无 IO。未声明允许前缀（空/缺省）时默认放行 —— 自由对话、
 * 老调用方行为不变；只有显式 declare 了范围的 run 才受约束。
 * 前缀比较统一成正斜杠 + 去尾斜杠，路径要么精确相等、要么是「前缀 + /」的子路径，
 * 避免 `/src/utils` 误匹配 `/src/utilss`。
 *
 * 词法自归一（R40-C1）：路径与前缀都先 `posix.normalize` 折叠 `.` / `..` 段，
 * 不接受调用方已归一的前提（`./src/x.ts` 曾被判越界、`src/../../etc/passwd`
 * 曾被判放行）；归一后仍以 `..` 开头（上跳段）的一律 fail-closed 拒绝。
 *
 * 形参命名（R97-C1 = backlog R88-C1′）：形参名**不得**再用 `relPath` /
 * `allowedPrefixes` —— 这两个名字是 R88-C1 从 `GateWriteCallInput` 删掉的
 * 死字段名，同名会让读代码的人以为「写范围锁的输入就是那两个字段」，
 * 甚至以为范围锁已随死字段一起废了。现用 `targetPath` / `allow` 区分。
 */
function normalizeRelPath(p: string): string {
  return path.posix.normalize(p.replace(/\\/g, '/')).replace(/\/+$/, '');
}

/**
 * 越界拒绝落账（R89-C1 = backlog R82-C3）。
 *
 * 为什么需要：越界被拒后只回一个 `security` 口径的 outcome，而 `tool_calls.error_kind`
 * 是 TEXT 列、与其它 `security` 拒绝混在一列，于是「越界了几次 / 想写到哪 / 允许前缀是什么」
 * 在观测面上**查不到**。走**写白名单内已有**的审计通道 `appendServiceAudit`
 * （7 个生产调用点已接线），不新造通道、不动 LOCKED 枚举。
 *
 * 写失败不得让写闸崩（`appendServiceAudit` 自带 catch，返回 false）——记账是观测增强，不是依赖。
 *
 * @param logPath 可选覆盖审计文件路径（测试注入临时目录用）；缺省读 env
 *                `SERVICE_AUDIT_LOG_PATH`，再缺省 **写白名单内**的
 *                `codelens-run/write-scope-reject.jsonl`。
 *
 * 为什么默认路径不用 `.self-upgrade/service-audit.jsonl`（R90-C1 = backlog R89-C1′）：
 *   `.self-upgrade/` 是**禁写区**（任务书硬约束）。R89-C1 把账本通道接上后，
 *   **四个生产调用点一个都没传 `logPath`**，于是默认路径落在禁写区 →
 *   `appendServiceAudit` catch 住返回 false，写闸不崩、账也没了：
 *   「闸还在、账没了」完全不可见 —— 观测面刚补上就立刻失明。
 *   现在默认路径改到白名单内的 `codelens-run/write-scope-reject.jsonl`，
 *   调用方**不传**也能落账（接线单要的是「不传也对」，不是「记得传」）。
 */
export function defaultScopeAuditLogPath(): string {
  return path.resolve(process.cwd(), '..', 'codelens-run', 'write-scope-reject.jsonl');
}

function noteScopeReject(targetPath: string, allow: readonly string[], reason: string, logPath?: string): void {
  appendServiceAudit(
    'write-scope-reject',
    { relPath: targetPath, allowedPrefixes: [...allow], reason },
    'write-guard',
    logPath ?? defaultScopeAuditLogPath(),
  );
}

export function writeScopeFor(
  targetPath: string,
  allow?: readonly string[] | null,
  logPath?: string,
): WriteGateVerdict {
  if (!allow || allow.length === 0) return { allowed: true };
  const norm = normalizeRelPath(targetPath);
  // 上跳段 fail-closed：归一后仍以 `..` 开头说明路径想跳出声明范围，直接拒绝。
  if (norm === '..' || norm.startsWith('../')) {
    const reason = `NOT_RUN：写入路径 ${targetPath} 含上跳段（..），不接受`;
    noteScopeReject(targetPath, allow, reason, logPath);
    return { allowed: false, reason };
  }
  const inScope = allow.some((prefix) => {
    const np = normalizeRelPath(prefix);
    if (!np || np === '.' || np === '..' || np.startsWith('../')) return false;
    return norm === np || norm.startsWith(`${np}/`);
  });
  if (inScope) return { allowed: true };
  const reason = `NOT_RUN：写入路径 ${targetPath} 不在本次任务声明的写范围内（允许前缀：${allow.join(', ')}）。若要写该路径，请先扩展写范围声明，而不是绕过`;
  noteScopeReject(targetPath, allow, reason, logPath);
  return { allowed: false, reason };
}

export interface GateWriteCallInput {
  /** 当前上下文占用率（estimatedTokens / contextWindow，已 clamp）；缺失/非法时按 0 处理（默认放行）。 */
  occupancy?: number | null;
  /** 非空表示 run 已进入该收尾原因；缺失时默认放行。 */
  finishReason?: string | null;
  /** 工具 wireName；只对 fs_write 生效，其它工具一律放行。 */
  toolName?: string;
  /** fs_write 的 operation；不在写操作集合内（读操作/未知）一律放行。 */
  operation?: string;
  /** 计划条目准入：会话的计划条目列表（来自 plan.service）。缺失时不启用计划准入（向后兼容）。 */
  admissionItems?: readonly AdmissionItem[];
  /** 计划条目准入：被认领为当前活跃的条目 id。 */
  activeItemId?: string | null;
  /** 计划条目准入：本次写请求声明执行的条目 id（planItemId）。 */
  planItemId?: string | null;
}

/**
 * 写闸的引擎接入形态：判定一次工具调用是否放行写入。
 *
 * 纯函数、无 IO：只对 fs_write 的写操作生效，读操作与其它工具直接放行；
 * occupancy / finishReason 缺失时默认放行，保证旧调用方（未传这两个字段的
 * ToolExecutionContext）行为不变。
 */
export function gateWriteCall(input: GateWriteCallInput): WriteGateVerdict {
  const toolName = input.toolName ?? 'fs_write';
  if (toolName !== 'fs_write' && toolName !== 'fs.write') return { allowed: true };
  const operation = input.operation ?? '';
  if (!FS_WRITE_OPERATIONS.has(operation)) return { allowed: true };

  // 写范围锁不在这里判：本函数无 IO、拿不到真实路径，且**生产调用方零传参**
  // （唯一调用方 fs-write.tool.ts:101 只传 occupancy / finishReason / 计划准入）。
  // 范围锁已在三处真正生效：fs-write.tool.ts:114（jail 之后）、:265（rename 目标）、
  // write-intent.ts:86（执行器级前置）、tool-forge-shared.ts:28（forge 五处写点）。
  // 这里若再判一次，就是第 4 处重复实现 —— 死字段，已删（R88-C1）。

  // 计划条目准入：仅当调用方提供了准入上下文时启用（向后兼容）。
  // 旧调用方不传这些字段 → 跳过，行为与改造前完全一致。
  if (input.admissionItems !== undefined || input.activeItemId !== undefined || input.planItemId !== undefined) {
    const decision = evaluatePlanAdmission({
      items: input.admissionItems ?? [],
      activeItemId: input.activeItemId,
      requestedItemId: input.planItemId,
      toolName,
      operation,
    });
    if (!decision.allowed) {
      const hint: Record<string, string> = {
        'no-active-item': '请先建/认领一个活跃计划条目再写入',
        'item-not-active': '请声明本次写请求的 planItemId',
        'item-unknown': 'planItemId 必须等于当前活跃条目 id',
      };
      return { allowed: false, reason: `NOT_RUN：计划条目准入拒绝（${decision.reason}）。${hint[decision.reason] ?? ''}` };
    }
  }

  const occupancy = typeof input.occupancy === 'number' && Number.isFinite(input.occupancy) ? input.occupancy : 0;
  return writeGateFor(occupancy, input.finishReason ?? null);
}

/**
 * 写闸拒绝的**口径**（不是 error kind 枚举）。
 *
 * 背景（R82-C2）：旧实现对**所有**拒绝一律标 `kind: 'circuit_open'` —— 于是
 * 「上下文见顶 / 异常收尾熔断」与「写到声明范围之外」在账本里长得一模一样
 * （`tool_calls.error_kind` 是 TEXT 列，无枚举校验），熔断计数与观测面被污染。
 *
 * 约束：`ToolErrorKind` 是 LOCKED 的 10 值枚举（ADR-023，`types/error-kind.ts`），
 * **不得为了加区分而增第 11 个值**（typecheck 已实证：`GateRejectionKind` 直接塞进
 * `error.kind` 会红，见 `tsc --noEmit` 报错）。因此区分走**既有枚举内**的语义：
 *   - 范围锁越界 = 被安全策略拒绝 → `kind: 'security'`（枚举内，语义最贴近）；
 *   - 熔断 / occupancy / 计划准入 = 运行时闸 → `kind: 'circuit_open'`（不变）。
 * 两者在账本里因此**可区分**，且不破坏 LOCKED 枚举。
 */
export type GateRejectionReason = 'circuit_open' | 'scope_violation';

/** 口径 → 落账 error kind（LOCKED 枚举内的值）。 */
const GATE_REJECTION_KIND: Record<GateRejectionReason, 'circuit_open' | 'security'> = {
  circuit_open: 'circuit_open',
  scope_violation: 'security',
};

/**
 * 写闸拒绝时给 fs.write 的统一 outcome（NOT_RUN 语义，结构化兼容 ToolOutcome）。
 *
 * @param reason 人类可读拒绝理由（NOT_RUN 语义，可直接回喂 observation）
 * @param kind   拒绝口径：`scope_violation` = 写范围锁越界；缺省 `circuit_open`（向后兼容）
 */
export function gateRejectionOutcome(reason?: string, kind: GateRejectionReason = 'circuit_open') {
  const message = reason ?? 'NOT_RUN：写闸关闭，写入被拒绝';
  return {
    ok: false,
    summary: message,
    error: { code: 'WRITE_GATE_CLOSED', kind: GATE_REJECTION_KIND[kind], message, retryable: false },
  };
}
