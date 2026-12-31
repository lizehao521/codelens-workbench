import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { FailureTrioPanel, resolveFailureTrio } from '../src/components/product/FailureTrioPanel';
import { RunReportCard } from '../src/components/product/RunReportCard';
import { useRunStore } from '../src/stores/runStore';
import type { FailureTrio, RunOutcome, RunReport } from '../src/types';

type Input = Pick<RunReport, 'outcome' | 'finishReason' | 'reason' | 'failure' | 'fileChangeCount'>;

function input(over: Partial<Input> = {}): Input {
  return { outcome: 'completed', finishReason: 'stop', reason: null, failure: undefined, fileChangeCount: 2, ...over };
}

function expectTrioShape(trio: FailureTrio | null): FailureTrio {
  expect(trio).not.toBeNull();
  const t = trio!;
  expect(t.code).toBeTruthy();
  expect(t.reason.length).toBeGreaterThan(0);
  expect(t.nextStep.length).toBeGreaterThan(0);
  expect(t.recovery.kind).toBe('resume_text');
  expect(t.recovery.label.length).toBeGreaterThan(0);
  expect(t.recovery.prompt.length).toBeGreaterThan(0);
  return t;
}

describe('resolveFailureTrio 客户端兜底', () => {
  const failureReasons = [
    'stalled',
    'context_full',
    'stream_interrupted',
    'circuit_open',
    'budget_exhausted',
    'max_iterations',
    'aborted',
  ] as const;

  it.each(failureReasons)('覆盖失败 finishReason=%s（即使 outcome 仍是 completed）', (finishReason) => {
    expectTrioShape(resolveFailureTrio(input({ finishReason })));
  });

  it('context_full 的恢复 prompt 明确要求保留会话与产物、不重建会话', () => {
    const t = expectTrioShape(resolveFailureTrio(input({ finishReason: 'context_full' })));
    expect(t.recovery.prompt).toContain('保留当前会话与已落盘产物');
    expect(t.recovery.prompt).toContain('不要重建会话');
  });

  const failureOutcomes: RunOutcome[] = ['budget_exhausted', 'max_iterations', 'stalled', 'error'];
  it.each(failureOutcomes)('覆盖失败 outcome=%s（finishReason 缺失时）', (outcome) => {
    expectTrioShape(resolveFailureTrio(input({ outcome, finishReason: null, reason: '服务端原因' })));
  });

  it('converged 且 0 文件改动判为假收敛（不假装成功）', () => {
    const t = expectTrioShape(resolveFailureTrio(input({ outcome: 'converged', finishReason: 'converged', fileChangeCount: 0 })));
    expect(t.code).toBe('RUN_FALSE_CONVERGED');
  });

  it('outcome=aborted 且 finishReason 缺失时仍兜底出三件套（不遗漏失败终态）', () => {
    expectTrioShape(resolveFailureTrio(input({ outcome: 'aborted', finishReason: null })));
  });

  it('干净 completed/stop 与正常有改动的 converged 返回 null', () => {
    expect(resolveFailureTrio(input({ outcome: 'completed', finishReason: 'stop' }))).toBeNull();
    expect(resolveFailureTrio(input({ outcome: 'converged', finishReason: 'converged', fileChangeCount: 3 }))).toBeNull();
  });

  it('服务端已下发 failure 时直接透传，不覆盖', () => {
    const serverTrio: FailureTrio = {
      code: 'RUN_SERVER_CUSTOM',
      reason: '服务端原因',
      nextStep: '服务端下一步',
      recovery: { kind: 'resume_text', label: '一键恢复续跑', prompt: '服务端续跑指令' },
    };
    expect(resolveFailureTrio(input({ outcome: 'error', failure: serverTrio }))).toBe(serverTrio);
  });
});

describe('FailureTrioPanel 渲染与交互', () => {
  it('渲染原因 / 下一步 / 一键恢复按钮，点击回调携带 trio', () => {
    const trio: FailureTrio = {
      code: 'RUN_STALLED',
      reason: '工具持续失败且 0 文件改动',
      nextStep: '换路径续跑',
      recovery: { kind: 'resume_text', label: '一键恢复续跑', prompt: '继续任务' },
    };
    const onRecover = vi.fn();
    const { container } = render(<FailureTrioPanel trio={trio} onRecover={onRecover} />);
    expect(container.querySelector('[data-failure-code="RUN_STALLED"]')).toBeTruthy();
    expect(container.textContent).toContain('原因：');
    expect(container.textContent).toContain('工具持续失败且 0 文件改动');
    expect(container.textContent).toContain('下一步：');
    expect(container.textContent).toContain('换路径续跑');
    const btn = screen.getByTestId<HTMLButtonElement>('failure-trio-recover');
    expect(btn.getAttribute('aria-label')).toBe('一键恢复续跑');
    expect(btn.textContent).toBe('一键恢复续跑');
    expect(btn.disabled).toBe(false);
    fireEvent.click(btn);
    expect(onRecover).toHaveBeenCalledTimes(1);
    expect(onRecover).toHaveBeenCalledWith(trio);
  });

  it('无 onRecover 或 disabled 时禁用按钮', () => {
    const trio = expectTrioShape(resolveFailureTrio(input({ outcome: 'error', finishReason: null })));
    const { rerender } = render(<FailureTrioPanel trio={trio} />);
    expect(screen.getByTestId<HTMLButtonElement>('failure-trio-recover').disabled).toBe(true);
    rerender(<FailureTrioPanel trio={trio} onRecover={() => {}} disabled />);
    expect(screen.getByTestId<HTMLButtonElement>('failure-trio-recover').disabled).toBe(true);
  });
});

describe('RunReportCard 假收敛 badge 与 disabled 透传', () => {
  const fullReport = (over: Partial<RunReport>): RunReport => ({
    ...input({ fileChangeCount: 0 }),
    runId: 'run-card-1', sessionId: 's1', statusCode: 'RUN_CONVERGED', notDone: [],
    hasMaterialChange: true, triggers: [], fileChangeCount: 0,
    ...over,
  } as unknown as RunReport);

  it('假收敛报告 badge 显示「疑似假收敛」而非「收敛停止」，按钮透传 disabled 与回调', () => {
    useRunStore.setState({ report: fullReport({ outcome: 'converged', finishReason: 'converged', reason: '连续多轮无新增文件改动，我判断已到头' }), streaming: true });
    const onRecover = vi.fn();
    try {
      const { container } = render(<RunReportCard onRecover={onRecover} disabled />);
      expect(container.textContent).toContain('疑似假收敛 · 0 文件改动');
      expect(container.textContent).not.toContain('收敛停止 · 未完成');
      const btn = screen.getByTestId<HTMLButtonElement>('failure-trio-recover');
      expect(btn.disabled).toBe(true);
      fireEvent.click(btn);
      expect(onRecover).not.toHaveBeenCalled();
      useRunStore.setState({ streaming: false });
      const { rerender } = render(<RunReportCard onRecover={onRecover} />);
      rerender(<RunReportCard onRecover={onRecover} />);
      expect(screen.getAllByTestId('failure-trio-recover').length).toBeGreaterThan(0);
    } finally {
      useRunStore.setState({ report: null, streaming: false });
    }
  });

  it('runStore.applyRunReport：新一轮 streaming 且 runId 不同时丢弃迟到旧报告，同轮/非 streaming 正常写入', () => {
    useRunStore.setState({ report: null, streaming: true, runId: 'new-run' });
    try {
      useRunStore.getState().applyRunReport(fullReport({ runId: 'old-run', outcome: 'error' }));
      expect(useRunStore.getState().report).toBeNull();
      useRunStore.getState().applyRunReport(fullReport({ runId: 'new-run', outcome: 'error' }));
      expect(useRunStore.getState().report?.runId).toBe('new-run');
      useRunStore.setState({ streaming: false });
      useRunStore.getState().applyRunReport(fullReport({ runId: 'final-run', outcome: 'completed' }));
      expect(useRunStore.getState().report?.runId).toBe('final-run');
    } finally {
      useRunStore.setState({ report: null, streaming: false });
    }
  });
});
