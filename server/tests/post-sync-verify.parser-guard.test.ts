/**
 * post-sync-verify 解析器契约闸（轮 6 · R6-C8 · 裸奔#3）。
 *
 * 旧实现：第一章「同步状态核查」缺失 → `sections.get('一') ?? []` → 静默返回 []，
 * 而第二/三章缺失会抛 REPORT_PARSE_FAILED —— 同一份报告两套判据。
 * R6-C8：第一章缺失必须与二三章同口径抛 REPORT_PARSE_FAILED。
 */
import { describe, it, expect } from 'vitest';
import { parseReport } from '../src/services/post-sync-verify/report-parser.js';
import { AppError } from '../src/utils/errors.js';

const REPORT = `# 报告

> 生成时间：2026-11-29 20:32

## 一、同步状态核查

| 核查项 | 结论 |
|---|---|
| 主仓库工作区 ↔ repo-push 镜像 | 逐文件完全一致 |

## 二、已完成清单

### 2.1 审计/对抗闭环 A-1 → A-16
审计闭环内容。

### 2.2 落地到 CI/src 的正式模块
落地模块内容。

### 2.3 验收基线（全部实测）
验收基线内容。

### 2.4 推演工作台（全栈工程）
推演工作台内容。

### 2.5 决策留痕
决策留痕内容。

## 三、未完成 / 待办清单

### 3.1 未 promote 的架构候选
未 promote 候选内容。

### 3.2 降级观察项
降级观察项内容。

### 3.3 环境遗留
环境遗留内容。

### 3.4 派单/模型侧顽疾
派单顽疾内容。

### 3.5 本次合并补齐的缺口
合并缺口内容。
`;

/** 删掉「## 一、」整节（从该标题到下一个主章节标题之前）。 */
function removeChapterOne(content: string): string {
  const start = content.indexOf('## 一、');
  const end = content.indexOf('## 二、');
  return content.slice(0, start) + content.slice(end);
}

describe('R6-C8 第一章缺失必须抛 REPORT_PARSE_FAILED（与二三章一致）', () => {
  it('基线：完整报告解析成功且 syncStatus 非空', () => {
    const report = parseReport(REPORT, 'report.md');
    expect(report.syncStatus.length).toBeGreaterThan(0);
    expect(report.syncStatus[0]!.item).toContain('主仓库');
  });

  it('删掉「## 一、」整节 → 抛 AppError REPORT_PARSE_FAILED', () => {
    const broken = removeChapterOne(REPORT);
    expect(broken.includes('## 一、')).toBe(false);
    expect(() => parseReport(broken, 'report.md')).toThrow(AppError);
    expect(() => parseReport(broken, 'report.md')).toThrow('REPORT_PARSE_FAILED');
  });

  it('第一章存在但为空壳（无表格行）→ 不因缺章节抛错（边界保持）', () => {
    const emptyChapter = REPORT.replace('| 核查项 | 结论 |\n|---|---|\n| 主仓库工作区 ↔ repo-push 镜像 | 逐文件完全一致 |', '（无表格）');
    const report = parseReport(emptyChapter, 'report.md');
    expect(report.syncStatus).toEqual([]);
  });
});
