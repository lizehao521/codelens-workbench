/**
 * post-sync-verify 组件交付物检查器编排。
 *
 * 按 category 分派 5 类子检查：
 *   审计闭环 → 核查 docs/audit/codelens-rsi-loop/ 下 A-1→A-16 交付物文件存在性 + 非空 + 裁决关键词（裁决/结论）
 *   落地模块 → 核查 server/src/services/governance/ 五模块 + budget 系列文件 + gateway 叠加文件存在性
 *   验收基线 → 委托 baseline-verifier.checkBaseline
 *   推演工作台 → 委托 workbench-verifier.checkWorkbench
 *   决策留痕 → 委托 decision-log-checker.checkDecisionLog
 *
 * 聚合子检查结果为 VerificationRecord[]，每项结论为"验证通过"或"待验证"+实证路径+备注。
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { CompletedItem, CompletedCategory, VerificationRecord, CheckerContext, VerificationConclusion } from './types.js';
import { checkBaseline } from './baseline-verifier.js';
import { checkWorkbench } from './workbench-verifier.js';
import { checkDecisionLog } from './decision-log-checker.js';
import { resolveRepoRoot } from './repo-layout.js';

/** 审计闭环交付物目录（相对 sandbox root）。 */
const AUDIT_DIR = path.join('docs', 'audit', 'codelens-rsi-loop');
/** 治理模块目录（相对 sandbox root）。 */
const GOVERNANCE_DIR = path.join('server', 'src', 'services', 'governance');
/** gateway 叠加文件（相对 sandbox root）。 */
const GATEWAY_FILE = path.join('server', 'src', 'services', 'tools', 'security-gateway.ts');

/** 治理五模块文件名（对齐 spec §5.1.1.2）。 */
const GOVERNANCE_MODULES = [
  'permission-contract.ts',
  'decision-audit.ts',
  'revocation-registry.ts',
  'contract-gate.ts',
  'contract-authority.ts',
] as const;

/** budget 系列文件名。 */
const BUDGET_FILES = [
  'budget-guard.ts',
  'budget-authority.ts',
  'budget-gate.ts',
] as const;

/** output 系列文件名（在 governance 目录下）。 */
const OUTPUT_FILES = [
  'output-continuation.ts',
  'output-budget.ts',
] as const;

/** 构建一条 VerificationRecord。 */
function makeRecord(
  编号: string,
  conclusion: VerificationConclusion,
  备注: string,
  实证路径: string,
): VerificationRecord {
  return {
    编号,
    结论: conclusion,
    时间戳: new Date().toISOString(),
    范围: '全部',
    备注,
    实证路径,
  };
}

/** 子检查器抛错时的降级记录：结论「异常」，不中断其余类别（R6-C5）。 */
function makeAbnormalRecord(category: CompletedCategory, sandboxRoot: string, err: unknown): VerificationRecord {
  const message = err instanceof Error ? err.message : String(err);
  return makeRecord(`已完成-${category}-异常`, '异常', `检查器异常: ${message.slice(0, 200)}`, sandboxRoot);
}

/**
 * 核查审计闭环 A-1→A-16 交付物：文件存在 + 非空 + 含裁决关键词（裁决/结论）。
 *
 * R6-C11：旧实现只做文件名前缀匹配（空文件也能「验证通过」），与同文件内
 * checkRedline 的「内容比对」口径不一致；这里对齐为内容级判据。
 */
function checkAuditClosure(sandboxRoot: string): VerificationRecord[] {
  const auditDir = path.join(sandboxRoot, AUDIT_DIR);
  const records: VerificationRecord[] = [];
  let files: string[] = [];
  if (existsSync(auditDir)) {
    try {
      files = readdirSync(auditDir);
    } catch {
      files = [];
    }
  }
  for (let i = 1; i <= 16; i++) {
    // 匹配 codelens-a{i} 后跟非数字字符（避免 a1 匹配 a10）
    const re = new RegExp(`^codelens-a${i}(\\D|$)`);
    const matched = files.find((f) => re.test(f));
    let conclusion: VerificationConclusion = '待验证';
    let remark: string;
    if (!matched) {
      remark = `A-${i} 交付物文件未找到`;
    } else {
      try {
        const content = readFileSync(path.join(auditDir, matched), 'utf-8');
        if (content.trim() === '') {
          remark = `A-${i} 交付物文件为空（${matched}）`;
        } else if (!content.includes('裁决') && !content.includes('结论')) {
          remark = `A-${i} 交付物缺少裁决关键词（裁决/结论）（${matched}）`;
        } else {
          conclusion = '验证通过';
          remark = '无';
        }
      } catch {
        remark = `A-${i} 交付物读取失败（${matched}）`;
      }
    }
    records.push(makeRecord(`已完成-审计闭环-A-${i}`, conclusion, remark, auditDir));
  }
  return records;
}

/**
 * 批量核查文件存在性（R6-C16：三段同构循环收敛为参数化 helper）。
 * 产出记录的顺序/编号（`已完成-落地模块-<file>`）/结论/备注/实证路径与旧循环逐字段等价。
 */
function checkFilesExist(
  dir: string,
  files: readonly string[],
  missingRemark: (file: string) => string,
): VerificationRecord[] {
  const records: VerificationRecord[] = [];
  for (const f of files) {
    const file = path.join(dir, f);
    const exists = existsSync(file);
    const conclusion: VerificationConclusion = exists ? '验证通过' : '待验证';
    records.push(makeRecord(`已完成-落地模块-${f}`, conclusion, exists ? '无' : missingRemark(f), file));
  }
  return records;
}

/** 核查落地模块：governance 五模块 + budget 系列 + output 系列 + gateway 叠加。 */
function checkLandingModules(sandboxRoot: string): VerificationRecord[] {
  const govDir = path.join(sandboxRoot, GOVERNANCE_DIR);
  const gatewayFile = path.join(sandboxRoot, GATEWAY_FILE);
  const records: VerificationRecord[] = [
    ...checkFilesExist(govDir, GOVERNANCE_MODULES, (f) => `模块文件未找到: ${f}`),
    ...checkFilesExist(govDir, BUDGET_FILES, (f) => `budget 文件未找到: ${f}`),
    ...checkFilesExist(govDir, OUTPUT_FILES, (f) => `output 文件未找到: ${f}`),
  ];

  // gateway 叠加
  const gwExists = existsSync(gatewayFile);
  const gwConclusion: VerificationConclusion = gwExists ? '验证通过' : '待验证';
  const gwRemark = gwExists ? '无' : 'gateway 叠加文件未找到';
  records.push(makeRecord('已完成-落地模块-gateway叠加', gwConclusion, gwRemark, gatewayFile));

  return records;
}

/**
 * 交付物检查器编排。按 category 分派 5 类子检查，聚合结果。
 *
 * @param items 已完成项清单（来自解析器）
 * @param ctx 检查器上下文
 * @returns 聚合的 VerificationRecord[]
 */
export async function checkDeliverables(
  items: readonly CompletedItem[],
  ctx: CheckerContext,
): Promise<readonly VerificationRecord[]> {
  // 按 category 分组
  const byCategory: Record<string, CompletedItem[]> = {
    审计闭环: [],
    落地模块: [],
    验收基线: [],
    推演工作台: [],
    决策留痕: [],
  };
  for (const item of items) {
    if (byCategory[item.category]) {
      byCategory[item.category]!.push(item);
    }
  }

  const allRecords: VerificationRecord[] = [];
  // R6-C15：统一经 resolveRepoRoot 归一化（本地核查类检查器从仓库根寻址）
  const repoRoot = resolveRepoRoot(ctx.sandboxRoot);

  // R6-C5：每个子检查独立 try/catch —— 单检查器抛错只让该类记「异常」，不整体中断。
  // 1. 审计闭环（本地核查 A-1→A-16）
  if (byCategory['审计闭环']!.length > 0) {
    try {
      allRecords.push(...checkAuditClosure(repoRoot));
    } catch (err) {
      allRecords.push(makeAbnormalRecord('审计闭环', repoRoot, err));
    }
  }

  // 2. 落地模块（本地核查 governance + budget + output + gateway）
  if (byCategory['落地模块']!.length > 0) {
    try {
      allRecords.push(...checkLandingModules(repoRoot));
    } catch (err) {
      allRecords.push(makeAbnormalRecord('落地模块', repoRoot, err));
    }
  }

  // 3. 验收基线（委托 baseline-verifier）
  if (byCategory['验收基线']!.length > 0) {
    try {
      allRecords.push(...await checkBaseline(byCategory['验收基线']!, ctx));
    } catch (err) {
      allRecords.push(makeAbnormalRecord('验收基线', ctx.sandboxRoot, err));
    }
  }

  // 4. 推演工作台（委托 workbench-verifier）
  if (byCategory['推演工作台']!.length > 0) {
    try {
      allRecords.push(...await checkWorkbench(byCategory['推演工作台']!, ctx));
    } catch (err) {
      allRecords.push(makeAbnormalRecord('推演工作台', ctx.sandboxRoot, err));
    }
  }

  // 5. 决策留痕（委托 decision-log-checker）
  if (byCategory['决策留痕']!.length > 0) {
    try {
      allRecords.push(...await checkDecisionLog(byCategory['决策留痕']!, ctx));
    } catch (err) {
      allRecords.push(makeAbnormalRecord('决策留痕', ctx.sandboxRoot, err));
    }
  }

  return allRecords;
}