import type { FailureTrio, RunReport } from '../../types';

type TrioInput = Pick<RunReport, 'outcome' | 'finishReason' | 'reason' | 'failure' | 'fileChangeCount'>;

function makeTrio(code: string, reason: string, nextStep: string, prompt: string): FailureTrio {
  return { code, reason, nextStep, recovery: { kind: 'resume_text', label: '一键恢复续跑', prompt } };
}

/**
 * T-12：优先用服务端三件套；旧报告缺字段时按 outcome / finishReason 兜底，保证失败 UI 覆盖 100%。
 * 分支顺序与服务端 buildFailureTrio 对齐（stalled → 各异常收尾 → 预算 → 假收敛 → error）。
 */
export function resolveFailureTrio(report: TrioInput): FailureTrio | null {
  if (report.failure) return report.failure;
  const fr = report.finishReason;
  const out = report.outcome;
  if (fr === 'stalled' || out === 'stalled') {
    if (report.reason?.includes('假收敛')) {
      return makeTrio('RUN_FALSE_CONVERGED', '全程 0 文件改动且连续多轮无实质进展（无进展假收敛拦截），已按受阻停止处理，不再冒充完成。', '对照原始需求核验可验证交付物；若确为只读问答请直接给出结论，否则立即执行实际修改。', '上一轮被判定无进展假收敛（全程 0 文件改动）。请对照原始需求核验交付物：需要改文件则实际执行修改并验证，只读任务则直接输出完整结论。');
    }
    return makeTrio('RUN_STALLED', report.reason || '工具持续失败且 0 文件改动（或全程 0 改动空转），已判受阻停止。', '补充关键约束或失败原因提示后恢复续跑，引导模型换路径突破卡点。', '上一轮任务受阻停止（持续失败或无文件改动）。请总结卡点原因，换用其他思路或工具继续完成未完成的任务。');
  }
  if (fr === 'context_full') {
    return makeTrio('RUN_CONTEXT_FULL', report.reason || '上下文超出安全上限，本轮中止；会话与已落盘产物已保留。', '把剩余任务拆小分段执行；若再次因超限中止，请先精简会话或拆小子任务。', '请保留当前会话与已落盘产物，在当前会话继续：先用极小的只读步骤盘点进度，再把剩余任务拆成最小子步骤逐条执行；不要重建会话。');
  }
  if (fr === 'stream_interrupted') {
    return makeTrio('RUN_STREAM_INTERRUPTED', report.reason || '上游流式输出中断，本轮响应未完整结束。', '直接续跑，已完成的工具调用与文件改动会保留在会话中。', '上一轮流式输出中断，请盘点当前进度并继续完成未完成的任务。');
  }
  if (fr === 'circuit_open') {
    return makeTrio('RUN_CIRCUIT_OPEN', report.reason || '工具连续失败触发熔断，已暂停继续调用以免空转。', '检查失败工具的目标路径、参数或权限；确认修复后续跑，必要时换用其他工具。', '此前工具连续失败触发熔断。请先分析失败原因并调整工具用法或参数，然后继续完成未完成的任务。');
  }
  if (fr === 'max_iterations' || out === 'max_iterations') {
    return makeTrio('RUN_MAX_ITERATIONS', report.reason || '达到最大迭代轮次上限，任务尚未完成。', '接着当前进度续跑剩余步骤，或将大任务拆小后分批完成。', '上一轮达到轮次上限未完成。请基于当前已完成的进度继续执行剩余步骤直至任务完成。');
  }
  if (fr === 'aborted' || out === 'aborted') {
    return makeTrio('RUN_ABORTED', report.reason || '本轮运行被用户中止，任务未完成。', '确认中断前的改动无误后，从当前进度恢复续跑。', '上一轮运行被中止。请检查当前会话与文件状态，继续完成未完成的任务。');
  }
  if (fr === 'budget_exhausted' || out === 'budget_exhausted') {
    return makeTrio('RUN_BUDGET_EXHAUSTED', report.reason || '预算（轮次 / 工具调用 / token / 时长）耗尽，任务尚未完成。', '保留现有进度继续推进剩余未完成项；若反复触顶，可调高预算后再续跑。', '上一轮因预算耗尽未完成。请在已有进展基础上继续完成剩余任务，避免重复已完成的步骤。');
  }
  if (out === 'converged' && report.fileChangeCount === 0) {
    return makeTrio('RUN_FALSE_CONVERGED', '判定收敛但全程 0 文件改动（疑似假收敛），原收敛判据自述不作为交付证据。', '对照原始需求核验可验证交付物，未落地的部分立即实际修改并给出验证结果。', '上一轮被判为收敛但没有任何文件改动，疑似假收敛。请对照原始需求检查交付物：需要改文件则实际执行修改并验证，只读问答则直接给出完整结论。');
  }
  if (out === 'error') {
    return makeTrio('RUN_ERROR', report.reason || '运行过程中发生错误而终止，未能确认完成。', '查看错误原因并排除配置 / 上游 / 工具问题后，恢复续跑剩余任务。', '上一轮运行因错误终止。请先核查错误原因与当前进度，修复可恢复的问题后继续完成未完成的任务。');
  }
  return null;
}

export function FailureTrioPanel({
  trio,
  onRecover,
  disabled,
}: {
  trio: FailureTrio;
  onRecover?: (trio: FailureTrio) => void;
  disabled?: boolean;
}) {
  return (
    <div
      className="mt-2 rounded-md border border-danger bg-danger-subtle px-2.5 py-2 text-xs"
      data-failure-code={trio.code}
      role="alert"
    >
      <p className="text-danger">
        <span className="font-semibold">原因：</span>
        {trio.reason}
      </p>
      <p className="mt-1 text-text-secondary">
        <span className="font-semibold">下一步：</span>
        {trio.nextStep}
      </p>
      <div className="mt-2 flex justify-end">
        <button
          type="button"
          aria-label={trio.recovery.label}
          data-testid="failure-trio-recover"
          disabled={disabled || !onRecover}
          onClick={() => onRecover?.(trio)}
          className="rounded border border-danger px-2.5 py-1 text-xs font-medium text-danger transition-colors hover:bg-danger hover:text-bg-primary
            disabled:cursor-not-allowed disabled:opacity-50"
        >
          {trio.recovery.label}
        </button>
      </div>
    </div>
  );
}
