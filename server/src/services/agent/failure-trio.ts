/**
 * T-12 失败三件套（FailureTrio）：给所有失败 / 未完成终态统一产出
 * 「发生了什么（code/reason）+ 下一步怎么办（nextStep）+ 一键恢复动作（recovery）」。
 *
 * 干净 `stop` 完成态与「有文件改动的真收敛」返回 null，保证正常完成报告逐字节兼容。
 * 文案只写通用恢复指令，不拼密钥、本机绝对路径或原始堆栈。
 */
import type { FailureTrio, RunBudgetRecord, RunOutcome, RunStateData, StallCause } from '../../types/run-state.js';

const RECOVERY_LABEL = '一键恢复续跑';
const COMMON_PROMPT = '在当前会话继续，保留并利用已落盘产物，先只读盘点现状再继续，不要新建会话或重做已完成步骤';

function trio(code: string, reason: string, nextStep: string, prompt = COMMON_PROMPT): FailureTrio {
  return { code, reason, nextStep, recovery: { kind: 'resume_text', label: RECOVERY_LABEL, prompt } };
}

function isInvalidArgsTool(t: { status: string; errorCode: string | null }): boolean {
  const ec = (t.errorCode ?? '').toUpperCase();
  return ec === 'TOOL_ARGS_INVALID' || ec === 'INVALID_ARGS';
}

export function buildFailureTrio(input: {
  finishReason: string | null;
  outcome: RunOutcome;
  status: RunStateData['status'];
  budget: RunBudgetRecord | null;
  detail?: string | null;
  fileChangeCount: number;
  tools: RunStateData['tools'];
  stallCause?: StallCause | null;
}): FailureTrio | null {
  const { finishReason, outcome, status, budget, detail, fileChangeCount, tools, stallCause } = input;
  if (finishReason === 'stalled' || outcome === 'stalled') {
    // 结构化原因优先；legacy：仅无 stallCause 的旧 state 才按文案兜底识别无进展假收敛（新代码不得再依赖此分支）。
    const cause: StallCause | null = stallCause ?? (detail?.includes('假收敛') ? 'no_progress' : null);
    if (cause === 'no_progress') {
      return trio('RUN_FALSE_CONVERGED', '全程 0 文件改动且连续多轮无实质进展（无进展假收敛拦截），已按受阻停止处理，不再冒充完成', '对照原始需求核验可验证交付物；若确为只读问答请直接给出结论，否则立即执行实际修改', '上一轮被判定无进展假收敛（全程 0 文件改动）。请对照原始需求核验交付物：需要改文件则实际执行修改并验证，只读任务则直接输出完整结论。');
    }
    const argsFails = (tools ?? []).filter((t) => t.status === 'failed' && isInvalidArgsTool(t)).length;
    const code = argsFails >= 2 ? 'RUN_STALLED_INVALID_ARGS' : 'RUN_STALLED';
    const reason = argsFails >= 2
      ? `工具参数 JSON 持续解析失败导致受阻停止：连续多轮全部失败且 0 文件改动，参数失败共 ${argsFails} 次；当前会话与已落盘产物全部保留`
      : '工具持续失败且 0 文件改动，判定受阻停止，不再空转；当前会话与已落盘产物全部保留';
    return trio(
      code,
      reason,
      '点击「一键恢复续跑」在当前会话继续；若参数反复出错请先核对工具参数 schema（双引号/必填字段）或换用其它工具',
      '在当前会话继续，保留并利用已落盘产物，先只读盘点现状和最近失败的工具参数错误，修正参数或更换工具后继续，不要重做已完成步骤',
    );
  }
  if (finishReason === 'context_full') {
    return trio(
      'RUN_CONTEXT_FULL',
      detail?.trim() || '上下文超出安全上限，本轮已中止；当前会话与已落盘产物全部保留',
      '把后续任务拆小成更短的步骤分段执行，或直接点击「一键恢复续跑」在当前会话继续（无需新建会话）',
      '在当前会话继续（会话与已落盘产物已保留）：请先用极小的只读步骤盘点已完成进度，再把剩余任务拆成最小子步骤逐条执行，避免一次性读取或输出大段内容；不要重建会话。',
    );
  }
  if (finishReason === 'stream_interrupted') {
    return trio('RUN_STREAM_INTERRUPTED', detail?.trim() || '上游内容流中途断开，本轮回复未完整结束；已落盘产物仍然保留', '点击「一键恢复续跑」继续未完成部分，若反复断流可检查网络或更换模型通道');
  }
  if (finishReason === 'circuit_open') {
    return trio('RUN_CIRCUIT_OPEN', detail?.trim() || '同一工具连续失败触发熔断保护，本轮已停止继续调用该工具', '点击「一键恢复续跑」继续，并引导模型换用替代工具或先只读检查失败根因');
  }
  if (finishReason === 'max_iterations' || outcome === 'max_iterations') {
    return trio('RUN_MAX_ITERATIONS', detail?.trim() || '达到最大迭代轮数上限，剩余步骤尚未执行完毕', '把剩余步骤拆成更小的任务，或点击「一键恢复续跑」继续推进未完成项');
  }
  if (finishReason === 'aborted' || outcome === 'aborted' || status === 'aborted') {
    return trio('RUN_ABORTED', detail?.trim() || '本轮运行被中止，已落盘文件与会话上下文均已保留', '若中止是误操作或希望继续，可点击「一键恢复续跑」在当前会话接着执行');
  }
  if (finishReason === 'budget_exhausted' || outcome === 'budget_exhausted' || budget) {
    return trio('RUN_BUDGET_EXHAUSTED', detail?.trim() || '运行预算已触顶（轮次/工具/token/时长），任务在未完成处停止，已落盘产物全部保留', '调整或放宽预算限制后，点击「一键恢复续跑」从当前进度继续');
  }
  if (outcome === 'converged' && fileChangeCount === 0) {
    return trio('RUN_FALSE_CONVERGED', '全程 0 文件改动却报告收敛（疑似假收敛/只读空转），任务目标未必已达成', '点击「一键恢复续跑」要求模型给出可验证的交付物或明确说明为何无需改文件');
  }
  if (status === 'error' || outcome === 'error') {
    return trio('RUN_ERROR', detail?.trim() || '本轮运行因异常终止，未完成全部目标；已落盘产物仍保留在当前工作区', '点击「一键恢复续跑」先只读盘点当前进度与报错原因，再继续未完成的步骤');
  }
  return null;
}
