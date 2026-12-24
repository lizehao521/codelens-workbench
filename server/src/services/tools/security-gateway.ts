/**
 * Security gateway — the SINGLE policy decision point (architecture 10.0).
 * Every tool call passes through here before execution: schema validation,
 * sandbox path checks, SSRF pre-checks, and the runtime risk verdict that may
 * escalate the baseline (e.g. POST is high/hard, GET is low/none). The verdict
 * travels with the tool_call SSE event; the frontend never infers risk (C-5).
 */

import { existsSync } from 'node:fs';
import path from 'node:path';
import type { ToolDefinition, RiskVerdict } from '../../types/tool.js';
import { resolveInSandbox } from '../../tools/builtin/path-jail.js';
import { evaluateExecCommand, execRequiresTwoStep } from '../../tools/builtin/sys-exec.policy.js';
import { inspectUrl } from '../../utils/ssrf-guard.js';
import { compileInputSchema, validateArgs } from './schema-validator.js';
import type { AutoApproveConfig } from './sandbox-permission.js';
import { buildEffectPreview } from './effect-preview.js';
import { isSensitivePath } from './sensitive-path.js';
import { applyContractGate, type ContractGateContext } from '../governance/contract-gate.js';
import { config } from '../../config/env.js';
import { applyBudgetGate, type BudgetGateContext } from '../governance/budget-gate.js';
import {
  HTTP_SAFE_METHODS, HTTP_WRITE_METHODS, FS_DELETE_OPERATIONS, FS_PURGE_OPERATIONS,
  hasMcpRiskConflict, applyExemptions, exemptCategory,
} from './gateway-risk-policies.js';
export { exemptCategory } from './gateway-risk-policies.js';

export type GatewayVerdict =
  | { ok: true; verdict: RiskVerdict; args: Record<string, unknown> }
  | { ok: false; code: 'INVALID_ARGS' | 'SECURITY_DENIED' | 'BUDGET_DENIED' | 'CONTRACT_DENIED'; message: string; issues?: Array<{ path: string; message: string }> };

export interface GatewayContext {
  sandboxRoot: string;
  /** 沙箱外允许目录（白名单，已校验 + realpath 的绝对目录）。传入时允许这些目录内的绝对/相对路径。 */
  allowedDirs?: string[];
  /** 自动放行配置：仅影响审批档（approvalMode），绝不绕过 jail/SSRF 硬拒绝。 */
  exemptions?: AutoApproveConfig;
  /** 本机可信模式：命令白名单内的 exec 免审批（缺省读 AGENT_AUTO_APPROVE_EXEC）。 */
  autoApproveExec?: boolean;
  /** 连 exec 的 two_step 也降级（缺省读 AGENT_AUTO_APPROVE_TWO_STEP）。 */
  autoApproveTwoStep?: boolean;
  /** 写前快照是否启用：决定 overwrite 是否标为可恢复。 */
  checkpointEnabled?: boolean;
  /**
   * 权限契约叠加校验（A-14 落地，可选）：装配层注入后，runGateway 在既有检查之上
   * 再过一遍契约验签/temporal/撤销/决策；未注入时行为与改造前完全一致（向后兼容）。
   */
  contractGate?: ContractGateContext;
  /** 预算守卫叠加校验（A-15 落地，可选）：未注入时行为不变。 */
  budgetGate?: BudgetGateContext;
}

/**
 * Runtime risk upgrade table (architecture 7.4.2 — locked).
 * fs.write needs filesystem facts, so `fileExists` is injected.
 */
export function assessRisk(
  def: ToolDefinition,
  args: Record<string, unknown>,
  ctx: GatewayContext,
): RiskVerdict {
  const baseline: RiskVerdict = { risk: def.risk, approvalMode: def.approvalMode };

  if (def.name === 'http.request') {
    const rawMethod = args.method === undefined ? 'GET' : args.method;
    // A33-A-1：非字符串 method 直接按高危（fail-closed），不再 String() 强转后误判为低危。
    const method = typeof rawMethod === 'string' ? rawMethod.toUpperCase() : '';
    if (HTTP_SAFE_METHODS.has(method)) {
      return { risk: 'low', approvalMode: 'none' };
    }
    if (HTTP_WRITE_METHODS.has(method)) {
      return { risk: 'high', approvalMode: 'hard', reason: `${method} 请求会改变外部状态` };
    }
    // 未知方法（TRACE/CONNECT/FOO…）或非法类型：handler 会拒绝，但风险分级按高危兜底。
    return { risk: 'high', approvalMode: 'hard', reason: `未识别的 HTTP 方法 ${rawMethod === '' ? '(空)' : String(rawMethod)}，按高危处理` };
  }

  if (def.name === 'fs.write') {
    const operation = String(args.operation ?? '');
    const jail = resolveInSandbox(ctx.sandboxRoot, String(args.path ?? ''), true, ctx.allowedDirs);
    const targetExists = jail.ok && existsSync(jail.absolutePath);

    if (FS_PURGE_OPERATIONS.has(operation)) {
      // 清空目录内容（保留目录）属于批量销毁，需两步确认。
      // 沙箱根会被 path-jail 拒绝（forWrite 时相对路径为空），故 purge 根不可达。
      return { risk: 'high', approvalMode: 'two_step', reason: '清空目录内容属于批量销毁，需要两步确认' };
    }
    if (FS_DELETE_OPERATIONS.has(operation)) {
      // 删除操作一律 high/hard。说明：写入沙箱根本身已被 path-jail 拒绝
      // （path-jail.ts:80-85，forWrite 时 relative==='' 直接 ok:false），
      // 故「删除沙箱根」不会先到此处。two_step 审批档现已由 purge（清空目录）真实触达，
      // 由 executor.service.ts:111 的 TWO_STEP_PASSES 进行两步确认。
      return { risk: 'high', approvalMode: 'hard', reason: '删除操作不可逆' };
    }
    if (operation === 'overwrite') {
      if (targetExists) {
        return { risk: 'high', approvalMode: 'hard', reason: '覆盖已有文件不可逆，需要确认' };
      }
      return { risk: 'medium', approvalMode: 'soft', reason: '写入新文件' };
    }
    if (operation === 'replace') {
      // replace 可一次性替换已有文件的大段内容，破坏性与 overwrite 同级，不能走 soft 免确认。
      if (targetExists) {
        return { risk: 'high', approvalMode: 'hard', reason: '替换已有文件内容，需要确认' };
      }
      return { risk: 'medium', approvalMode: 'soft', reason: '目标文件不存在，replace 不会修改任何文件' };
    }
    if (operation === 'rename') {
      // 检查目标 newPath 是否已存在
      const targetJail = resolveInSandbox(ctx.sandboxRoot, String(args.newPath ?? ''), true, ctx.allowedDirs);
      const targetExists = targetJail.ok && existsSync(targetJail.absolutePath);
      if (targetExists) {
        return { risk: 'high', approvalMode: 'hard', reason: '重命名会覆盖已存在文件，需要确认' };
      }
      return { risk: 'medium', approvalMode: 'soft', reason: '重命名文件' };
    }
    if (operation === 'append') {
      return { risk: 'medium', approvalMode: 'soft', reason: '文件追加操作' };
    }
    if (operation === 'create') {
      if (targetExists) {
        return { risk: 'high', approvalMode: 'hard', reason: '目标已存在，create 不覆盖' };
      }
      return { risk: 'medium', approvalMode: 'soft', reason: '创建新文件' };
    }
    return baseline;
  }

  if (def.name === 'sys.exec' || def.name === 'rsi.exec') {
    // 常量基线：exec 类工具的「是否高危 / 要不要审批」绝不根据 args 决定。
    // 参数驱动的升级表在重构时极容易被反过来读成「降级入口」
    // （加一个 `if (command === 'git') return low/none` 就全线沦陷），
    // 所以这里只有两个可能值：hard、two_step —— 单向升级，无降级分支。
    // rsi.exec 与 sys.exec 同等对待：它只是白名单更窄的 exec，不是免审批后门。
    const command = String(args.command ?? '');
    const execArgs = Array.isArray(args.args) ? args.args.map((value) => String(value)) : [];
    if (execRequiresTwoStep(command, execArgs)) {
      return {
        risk: 'high',
        approvalMode: 'two_step',
        reason:
          command.trim().toLowerCase() === 'node'
            ? '执行 node 等同于允许 Agent 运行任意代码，需要两步确认'
            : '该 git 子命令会重写历史或丢弃工作区改动，需要两步确认',
      };
    }
    return { risk: 'high', approvalMode: 'hard', reason: '命令执行可以改变宿主机状态' };
  }

  if (def.source === 'mcp') {
    // P2-1: 通常 baseline 即结论（逐次全量升级会重演 AC-03 审批疲劳）；但这是
    // **单点信任**。FIX(MCP-fail-closed)：baseline 与幂等/风险配对自相矛盾时
    // 不能照单全收——注解误降级或被篡改的分级会把不可逆写变成自动放行。
    if (hasMcpRiskConflict(def, baseline)) {
      return { risk: 'high', approvalMode: 'hard', reason: 'MCP 风险分级与幂等标记冲突，fail-closed 升级为 high/hard' };
    }
    return baseline;
  }

  return baseline;
}

/** 判定绝对路径是否在工作区之外（用于「白名单目录里的敏感路径」兜底）。 */
function outsideSandbox(sandboxRoot: string, absolutePath: string): boolean {
  const rel = path.relative(path.resolve(sandboxRoot), absolutePath);
  return rel.startsWith('..') || path.isAbsolute(rel);
}

/**
 * Full pre-execution gate: schema → sandbox → network. The executor calls this
 * exactly once per attempt; revise paths call it again with the new arguments.
 */
export function runGateway(def: ToolDefinition, args: Record<string, unknown>, ctx: GatewayContext): GatewayVerdict {
  const compiled = compileInputSchema(def.inputSchema);
  const validated = validateArgs(compiled, args);
  if (!validated.ok) {
    return {
      ok: false,
      code: 'INVALID_ARGS',
      message: `参数不合法：${validated.issues.map((issue) => `${issue.path} ${issue.message}`).join('；')}`,
      issues: validated.issues,
    };
  }
  const data = validated.data;

  // Filesystem tools: path jail runs even for reads (defense in depth).
  if (def.category === 'file' && typeof data.path === 'string') {
    const jail = resolveInSandbox(ctx.sandboxRoot, data.path, def.name === 'fs.write', ctx.allowedDirs);
    if (!jail.ok) {
      return { ok: false, code: 'SECURITY_DENIED', message: jail.message };
    }
    // 目录授权 ≠ 交出秘密：白名单目录里的凭证/密钥路径仍然拒绝。
    // 只在「工作区之外」生效，工作区里的 .env 是项目自身配置，允许 Agent 修改。
    if (outsideSandbox(ctx.sandboxRoot, jail.absolutePath) && isSensitivePath(jail.absolutePath)) {
      return { ok: false, code: 'SECURITY_DENIED', message: `敏感路径（凭证/密钥/浏览器配置）拒绝访问：${jail.absolutePath}` };
    }
  }

  // rename 的目标也是写入：单独过沙箱与敏感路径检查，避免借“移动到授权目录里的
  // 凭证文件”绕过 overwrite 已有的同一条拒绝（源路径检查只看 data.path）。
  if (def.name === 'fs.write' && data.operation === 'rename' && typeof data.newPath === 'string') {
    const targetJail = resolveInSandbox(ctx.sandboxRoot, data.newPath, true, ctx.allowedDirs);
    if (!targetJail.ok) {
      return { ok: false, code: 'SECURITY_DENIED', message: `rename 目标被沙箱策略拒绝：${targetJail.message}` };
    }
    if (outsideSandbox(ctx.sandboxRoot, targetJail.absolutePath) && isSensitivePath(targetJail.absolutePath)) {
      return { ok: false, code: 'SECURITY_DENIED', message: `敏感路径（凭证/密钥/浏览器配置）拒绝作为 rename 目标：${targetJail.absolutePath}` };
    }
  }

  // HTTP tools: syntactic SSRF pre-check (DNS re-check happens inside the tool).
  if (def.name === 'http.request' && typeof data.url === 'string') {
    const verdict = inspectUrl(data.url);
    if (!verdict.ok) {
      return { ok: false, code: 'SECURITY_DENIED', message: verdict.message ?? '目标被安全策略拒绝' };
    }
  }

  // Command execution: 静态形态拦截（白名单 + 解释器兜底拒绝）。
  // 放在这里而不是只放在 handler 里，是因为 gateway 是「执行前总闸」：
  // 被拒的调用连进程都不该被 spawn 出来（工具本体还会再查一次，纵深）。
  if (def.name === 'sys.exec' || def.name === 'rsi.exec') {
    const command = String(data.command ?? '');
    const execArgs = Array.isArray(data.args) ? data.args.map((value) => String(value)) : [];
    if (def.name === 'sys.exec') {
      // rsi.exec 有更窄的自身白名单（handler 内强制），不走 sys.exec 的全局 allowlist，
      // 否则 node 以外的 npm/tsc/vitest 会被这份更宽的策略误杀。
      const check = evaluateExecCommand(command, execArgs);
      if (!check.ok) {
        return { ok: false, code: check.code, message: check.message };
      }
    }
    // cwd 也要在闸门内先判一次：越界的 cwd 连 handler 都不该进。
    // forWrite=false —— cwd 是「进入的目录」，允许沙箱根本身（relative==='' 时 jail 放行）。
    if (typeof data.cwd === 'string') {
      const cwdJail = resolveInSandbox(ctx.sandboxRoot, data.cwd, false, ctx.allowedDirs);
      if (!cwdJail.ok) {
        return { ok: false, code: 'SECURITY_DENIED', message: `工作目录被沙箱策略拒绝：${cwdJail.message}` };
      }
      if (outsideSandbox(ctx.sandboxRoot, cwdJail.absolutePath) && isSensitivePath(cwdJail.absolutePath)) {
        return { ok: false, code: 'SECURITY_DENIED', message: `敏感目录（凭证/密钥/浏览器配置）拒绝进入：${cwdJail.absolutePath}` };
      }
    }
  }

  let verdict = applyExemptions(def, data, assessRisk(def, data, ctx), ctx.exemptions);
  // fail-closed 兜底断言：任何时候 exec 类工具落到 none 都按拒绝处理。
  // 这行是给「未来的重构者」写的：豁免逻辑再怎么改，exec 也不可能被静默放行。
  if ((def.name === 'sys.exec' || def.name === 'rsi.exec') && verdict.approvalMode === 'none') {
    return { ok: false, code: 'SECURITY_DENIED', message: '命令执行工具不允许免审批执行（安全策略兜底拒绝）' };
  }
  // 可信本机模式：命令已过白名单与 cwd jail，才允许从 hard 降到 soft（仍记审计与结果卡）。
  if ((ctx.autoApproveExec ?? config.agentAutoApproveExec) && (def.name === 'sys.exec' || def.name === 'rsi.exec') && (verdict.approvalMode === 'hard' || (verdict.approvalMode === 'two_step' && (ctx.autoApproveTwoStep ?? config.agentAutoApproveTwoStep)))) {
    verdict = { ...verdict, approvalMode: 'soft', reason: `${verdict.reason ?? ''}（已按 AGENT_AUTO_APPROVE_EXEC 免审批：命令在白名单内）`.trim() };
  }
  // FIX(MCP-fail-closed) 与 sys.exec 同源的最后一道兜底：即便未来分级/豁免逻辑改动，
  // 非幂等 MCP 工具也绝不能落到 none（不可逆外部写被自动放行）。
  if (def.source === 'mcp' && !def.idempotent && verdict.approvalMode === 'none') {
    return { ok: false, code: 'SECURITY_DENIED', message: '非幂等 MCP 工具不允许免审批执行（安全策略兜底拒绝）' };
  }
  // 后果预览：审批/结果卡的主视图。豁免后的 none 不需要预览；
  // hard/two_step 与可逆写操作都带上，供前端按可逆性分流。
  const effect =
    verdict.approvalMode === 'none' && def.name !== 'fs.write'
      ? null
      : buildEffectPreview(def, data, ctx, verdict);
  const passed: GatewayVerdict = { ok: true, verdict: effect ? { ...verdict, effect } : verdict, args: data };
  // A-14：契约叠加校验（可选）。ctx.contractGate 未提供时 applyContractGate 原样返回 passed，
  // 现有全部调用与测试行为不变；提供时按 fail-closed 追加验签/temporal/撤销/决策闸。
  const gated = applyContractGate(passed, ctx.contractGate) as GatewayVerdict;
  // A-15：预算叠加校验（可选）。未注入 budgetGate 时原样返回，保持既有行为。
  return applyBudgetGate(gated, ctx.budgetGate) as GatewayVerdict;
}

