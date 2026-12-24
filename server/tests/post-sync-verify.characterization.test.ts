/**
 * post-sync-verify 落地模块 characterization 测试（轮 6 · R6-C16 · 裸奔#9）。
 *
 * 目的：在把 checkLandingModules 的 3 段同构循环参数化之前，先锁住「记录的顺序 /
 * 编号 / 结论 / 备注 / 实证路径」逐字段输出；重构后同测试必须保持全绿（等价证据）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkDeliverables } from '../src/services/post-sync-verify/deliverable-checker.js';
import type { CheckerContext, CompletedItem } from '../src/services/post-sync-verify/types.js';

const GOVERNANCE = ['permission-contract.ts', 'decision-audit.ts', 'revocation-registry.ts', 'contract-gate.ts', 'contract-authority.ts'];
const BUDGET = ['budget-guard.ts', 'budget-authority.ts', 'budget-gate.ts'];
const OUTPUT = ['output-continuation.ts', 'output-budget.ts'];

interface Row { 编号: string; 结论: string; 备注: string; 实证路径: string }

let sandboxRoot: string;
let govDir: string;
let gatewayFile: string;

const ITEMS: CompletedItem[] = [{ category: '落地模块', rawText: '落地模块', sectionRef: '2.2' }];

function ctx(): CheckerContext {
  return { sandboxRoot, signal: new AbortController().signal };
}

/** 依据「哪些文件存在」生成逐字段期望（模板与旧实现一致）。 */
function expectedRows(present: ReadonlySet<string>): Row[] {
  const rows: Row[] = [];
  const push = (f: string, missingRemark: string) => {
    rows.push({
      编号: `已完成-落地模块-${f}`,
      结论: present.has(f) ? '验证通过' : '待验证',
      备注: present.has(f) ? '无' : missingRemark,
      实证路径: path.join(govDir, f),
    });
  };
  for (const m of GOVERNANCE) push(m, `模块文件未找到: ${m}`);
  for (const b of BUDGET) push(b, `budget 文件未找到: ${b}`);
  for (const o of OUTPUT) push(o, `output 文件未找到: ${o}`);
  rows.push({
    编号: '已完成-落地模块-gateway叠加',
    结论: present.has('gateway') ? '验证通过' : '待验证',
    备注: present.has('gateway') ? '无' : 'gateway 叠加文件未找到',
    实证路径: gatewayFile,
  });
  return rows;
}

beforeEach(() => {
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-verify-char-'));
  govDir = path.join(sandboxRoot, 'server', 'src', 'services', 'governance');
  gatewayFile = path.join(sandboxRoot, 'server', 'src', 'services', 'tools', 'security-gateway.ts');
  mkdirSync(govDir, { recursive: true });
  mkdirSync(path.dirname(gatewayFile), { recursive: true });
  // 部分存在：permission-contract.ts、budget-guard.ts、gateway 文件
  writeFileSync(path.join(govDir, 'permission-contract.ts'), '// stub', 'utf-8');
  writeFileSync(path.join(govDir, 'budget-guard.ts'), '// stub', 'utf-8');
  writeFileSync(gatewayFile, '// stub', 'utf-8');
});

afterEach(() => {
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('R6-C16 落地模块记录逐字段等价（characterization）', () => {
  it('11 条记录的顺序/编号/结论/备注/实证路径与期望完全一致', async () => {
    const records = await checkDeliverables(ITEMS, ctx());
    const rows: Row[] = records
      .filter((r) => r.编号.startsWith('已完成-落地模块-'))
      .map((r) => ({ 编号: r.编号, 结论: r.结论, 备注: r.备注, 实证路径: r.实证路径 }));
    expect(rows).toEqual(expectedRows(new Set(['permission-contract.ts', 'budget-guard.ts', 'gateway'])));
    expect(rows).toHaveLength(11);
  });
});
