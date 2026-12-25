import { describe, expect, it } from 'vitest';
import { visibleTriggers } from '../src/lib/run-report-view';

describe('历史报告展示过滤', () => {
  it('隐藏已废弃的旧预算标签，保留真实风险项', () => {
    expect(visibleTriggers(['文件改动', '预算耗尽', '预算自适应', '审批'])).toEqual(['文件改动', '审批']);
  });

  it('R2-C1：`成本超阈值` 是活触发器，不得再被滤掉（服务端 R50-C3 会 push 它）', () => {
    // 只留这一条，证明它单独出现时也保留
    expect(visibleTriggers(['成本超阈值'])).toEqual(['成本超阈值']);
    // 与旧标签混排：只滤旧标签
    expect(visibleTriggers(['成本超阈值', '预算耗尽', '预算自适应'])).toEqual(['成本超阈值']);
  });

  it('两条旧预算标签全部出现时返回空列表', () => {
    expect(visibleTriggers(['预算耗尽', '预算自适应'])).toEqual([]);
  });
});
