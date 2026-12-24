/**
 * post-sync-verify tracker 修复测试（轮 6 · R6-C17 / R6-C18）。
 *
 * R6-C17（修复·裸奔#1）：环境遗留 / 派单顽疾 / 合并缺口 三类追踪必须从
 *   item.rawText 提取「状态 / 落地前置条件 / 阻塞原因」；rawText 无信息时
 *   降级为「待确认 + 报告未提供」，追踪编号不得再硬编码 D-06 / D-47。
 * R6-C18（修复·裸奔#2）：未promote候选三态——全存在 / 有缺失 / 未解析到候选名，
 *   阻塞原因分别为「无」/「文件未在 candidates/ 目录找到: X」/「报告未提供候选文件名」。
 */
import { describe, it, expect } from 'vitest';
import { trackUncompleted } from '../src/services/post-sync-verify/tracker.js';
import type { UncompletedItem } from '../src/services/post-sync-verify/types.js';

function item(category: UncompletedItem['category'], rawText: string): UncompletedItem {
  return { category, rawText, sectionRef: '3.x' };
}

// R6-C15：trackUncompleted 统一消费 ctx.sandboxRoot（不再读 process.cwd()）
const TCTX = { sandboxRoot: process.cwd() };

describe('R6-C17 三类追踪从 rawText 提取（不再硬编码结论）', () => {
  it('环境遗留：rawText 变更 → 输出随之变更', () => {
    const a = trackUncompleted([item('环境遗留', '状态：待确认\n落地前置条件：宿主侧恢复 Node\n阻塞原因：Node 版本漂移')], TCTX)[0]!;
    expect(a.当前状态).toBe('待确认');
    expect(a.落地前置条件).toBe('宿主侧恢复 Node');
    expect(a.阻塞原因).toBe('Node 版本漂移');

    const b = trackUncompleted([item('环境遗留', '状态：已缓解未根治\n落地前置条件：已固化 GOROOT\n阻塞原因：无')], TCTX)[0]!;
    expect(b.当前状态).toBe('已缓解未根治');
    expect(b.落地前置条件).toBe('已固化 GOROOT');
    expect(b.阻塞原因).toBe('无');
    expect(b.阻塞原因).not.toBe(a.阻塞原因);
  });

  it('环境遗留 rawText 无信息 → 待确认 + 报告未提供，追踪编号不硬编码 D-06', () => {
    const r = trackUncompleted([item('环境遗留', '内容。')], TCTX)[0]!;
    expect(r.当前状态).toBe('待确认');
    expect(r.落地前置条件).toBe('报告未提供');
    expect(r.阻塞原因).toBe('报告未提供');
    expect(r.追踪编号).not.toBe('D-06');
  });

  it('派单顽疾：状态/前置/阻塞来自 rawText，D 编号仍从 rawText 提取', () => {
    const r = trackUncompleted([item('派单顽疾', 'D-36 D-44 已缓解未根治\n落地前置条件：A-16 续写维修\n阻塞原因：模型吞字')], TCTX)[0]!;
    expect(r.追踪编号).toBe('D-36, D-44');
    expect(r.当前状态).toBe('已缓解未根治');
    expect(r.落地前置条件).toBe('A-16 续写维修');
    expect(r.阻塞原因).toBe('模型吞字');
  });

  it('派单顽疾 rawText 无信息 → 待确认 + 报告未提供', () => {
    const r = trackUncompleted([item('派单顽疾', '模型吞字')], TCTX)[0]!;
    expect(r.当前状态).toBe('待确认');
    expect(r.落地前置条件).toBe('报告未提供');
    expect(r.阻塞原因).toBe('报告未提供');
  });

  it('合并缺口：状态/前置/阻塞来自 rawText，追踪编号不硬编码 D-47', () => {
    const r = trackUncompleted([item('合并缺口', '状态：待排期\n落地前置条件：工作台纳入仓库\n阻塞原因：无')], TCTX)[0]!;
    expect(r.当前状态).toBe('待排期');
    expect(r.落地前置条件).toBe('工作台纳入仓库');
    expect(r.阻塞原因).toBe('无');
    expect(r.追踪编号).not.toBe('D-47');
  });

  it('合并缺口 rawText 无信息 → 待确认 + 报告未提供', () => {
    const r = trackUncompleted([item('合并缺口', '推演工作台纳入仓库')], TCTX)[0]!;
    expect(r.当前状态).toBe('待确认');
    expect(r.落地前置条件).toBe('报告未提供');
    expect(r.阻塞原因).toBe('报告未提供');
  });
});

describe('R6-C18 未promote候选三态归因（不把解析失败报成文件缺失）', () => {
  it('态1：有候选名且文件存在 → 阻塞原因=无', () => {
    const r = trackUncompleted([item('未promote候选', '`a121-monotonic-accept.candidate.ts` 待授权')], TCTX)[0]!;
    expect(r.阻塞原因).toBe('无');
    expect(r.追踪编号).toBe('a121-monotonic-accept.candidate.ts');
  });

  it('态2：有候选名但文件缺失 → 阻塞原因列出缺失文件名', () => {
    const r = trackUncompleted([item('未promote候选', '`no-such-candidate-xyz.candidate.ts` 待授权')], TCTX)[0]!;
    expect(r.阻塞原因).toBe('文件未在 candidates/ 目录找到: no-such-candidate-xyz.candidate.ts');
  });

  it('态3：未解析到候选名 → 阻塞原因=报告未提供候选文件名，追踪编号不为裸类型名', () => {
    const r = trackUncompleted([item('未promote候选', '内容。')], TCTX)[0]!;
    expect(r.阻塞原因).toBe('报告未提供候选文件名');
    expect(r.追踪编号).not.toBe('未promote候选');
  });
});
