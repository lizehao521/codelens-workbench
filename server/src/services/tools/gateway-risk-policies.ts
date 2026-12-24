/** 网关风险策略：HTTP/FS 方法常量、MCP fail-closed 复核与自动豁免映射。 */
import type { ToolDefinition, RiskVerdict } from '../../types/tool.js';
import type { AutoApproveConfig } from './sandbox-permission.js';

// A33-A-1：与 http-request.tool.ts 的 METHODS 白名单同步。只有 GET/HEAD 是安全读方法，
// 其余（含 TRACE/CONNECT/未知方法/非字符串）一律按高危处理，避免风险分级漏判为 low/none。
export const HTTP_SAFE_METHODS = new Set(['GET', 'HEAD']);
export const HTTP_WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
export const FS_DELETE_OPERATIONS = new Set(['delete']);
// 清空目录内容（保留目录本身）属于批量销毁，需两步确认（two_step）。
export const FS_PURGE_OPERATIONS = new Set(['purge']);
/**
 * 「改写/摧毁已有内容」的操作集合 —— 与 security-gateway.ts 的 high/hard 档一一对应：
 * delete（不可逆）、overwrite（目标已存在时不可逆）、replace（目标已存在时破坏性同级）。
 * 三者归入同一个豁免键 fsDestructive，用户打开「免审批」后待遇一致。
 */
export const FS_DESTRUCTIVE_OPERATIONS = new Set(['delete', 'overwrite', 'replace']);

/**
 * MCP 风险分级冲突复核（fail-closed）。
 *
 * ToolDefinition 不保留原始 annotations，只能从「分级结果 + 幂等标记」反推冲突。
 * adapter 的 gradeMcpRisk 合法配对仅三种：destructive→high/hard、readOnly→low/soft、
 * 其余→medium/soft，且**从不产生 none**。因此以下任一命中都视为被误降级/篡改：
 *  - high 却落到软审批（hard/two_step 以外）；
 *  - approvalMode=none（注解体系给不出该档）；
 *  - 声称 low（只读）却不是幂等（可重复产生副作用）。
 * 命中即升级 high/hard，不再信任 adapter 的单次判定。
 */
export function hasMcpRiskConflict(def: ToolDefinition, verdict: RiskVerdict): boolean {
  if (verdict.risk === 'high' && verdict.approvalMode !== 'hard' && verdict.approvalMode !== 'two_step') return true;
  if (verdict.approvalMode === 'none') return true;
  if (verdict.risk === 'low' && !def.idempotent) return true;
  return false;
}

/**
 * 豁免：把被豁免的高危操作 approvalMode 降级为 none（不再弹审批条）。
 * 仅当 verdict 本就需要审批时生效；jail/SSRF 的 SECURITY_DENIED 在此之前已由 runGateway 拦截，
 * 不会被豁免绕过（越界与危险 URL 仍被拒绝）。
 */
export function applyExemptions(
  def: ToolDefinition,
  args: Record<string, unknown>,
  verdict: RiskVerdict,
  exemptions?: AutoApproveConfig,
): RiskVerdict {
  if (!exemptions || verdict.approvalMode === 'none') return verdict;
  // FIX(MCP-fail-closed)：未标记 idempotent 的 MCP 工具是「未知写/可能不可逆」，
  // 永不自动放行。否则豁免逻辑可把 high 降为 none，让不可逆 MCP 写静默通过。
  if (def.source === 'mcp' && !def.idempotent) return verdict;
  const category = exemptCategory(def.name, args);
  if (category && exemptions[category]) {
    return { ...verdict, approvalMode: 'none', reason: `${verdict.reason ?? ''}（已按沙箱权限配置自动放行）`.trim() };
  }
  return verdict;
}

/**
 * 判定操作所属的高危类别（对应 AutoApproveConfig 的键）。
 * 参数是工具名而非 ToolDefinition：它只是「名字 → 类别」的映射，导出给判据/测试锁定。
 */
export function exemptCategory(toolName: string, args: Record<string, unknown> = {}): 'fsDestructive' | 'purge' | 'httpWrite' | null {
  // 硬约束：sys.exec 永不返回豁免类别 —— 自动放行配置在**结构上**无法豁免它。
  // 禁止为 exec 新增豁免键（AutoApproveConfig 只允许 fsDestructive / purge / httpWrite）。
  // 理由：exec 的语义是「启动任意程序」，不存在「这一类可以少看一眼」的细分，
  // 任何豁免键都等于一次点击换来永久 RCE。
  if (toolName === 'sys.exec' || toolName === 'rsi.exec') return null;
  if (toolName === 'fs.write') {
    const op = String(args.operation ?? '');
    if (FS_PURGE_OPERATIONS.has(op)) return 'purge';
    // replace 必须与 overwrite 同级归入 fsDestructive：security-gateway.ts 对两者在
    // 「目标已存在」时给出的是同一条 high/hard 判决（原文：replace 可一次性替换已有文件的
    // 大段内容，破坏性与 overwrite 同级）。豁免表若只列 overwrite，用户打开「免审批」后
    // 仍会在 replace 上被弹两次审批条——同一风险等级两套待遇，用户只会认为开关坏了。
    if (FS_DESTRUCTIVE_OPERATIONS.has(op)) return 'fsDestructive';
  }
  if (toolName === 'http.request') {
    const method = args.method === undefined ? 'GET' : String(args.method).toUpperCase();
    if (HTTP_WRITE_METHODS.has(method)) return 'httpWrite';
  }
  return null;
}
