// 请求构造纯函数（AUDIT-006 修复）：taskKind 真正进入请求体，且可对偶测试。
import type { AgentStreamRequest, Settings, Task } from '../types';

/**
 * FIX(H-推理模型参数)：识别 OpenAI o 系列（o1/o3/o4… 及 -mini/-preview/-pro 等变体）。
 * 这类模型只接受默认 temperature（非默认值一律 400），o 系列后续还改用
 * max_completion_tokens。匹配限定「o + 数字」开头，避免误伤 openai-* / gpt-* 等普通模型。
 */
export function isReasoningModel(model: string | undefined): boolean {
  return typeof model === 'string' && /^o[1-9]\d*(?:[-_.][a-z0-9]+)*$/i.test(model.trim());
}

export const TASK_MODES: Array<{ value: Task; label: string }> = [
  { value: 'analyze', label: '分析' },
  { value: 'explain', label: '解释' },
  { value: 'debug', label: '调试' },
  { value: 'optimize', label: '优化' },
  { value: 'verify', label: '验证' },
];

export function buildAgentStreamRequest(
  settings: Settings,
  message: string,
  sessionId: string,
  patch?: Partial<AgentStreamRequest>,
): AgentStreamRequest {
  const reasoning = isReasoningModel(settings.model);
  const request: AgentStreamRequest = {
    sessionId,
    provider: settings.provider,
    model: settings.model,
    message,
    channelMode: settings.channelMode ?? 'auto',
    // FIX(H-推理模型参数)：o 系列拒绝非默认 temperature（传 0.3 必 400），故省略该字段。
    // 普通模型行为完全不变，仍显式带 0.3。
    ...(reasoning ? {} : { temperature: 0.3 }),
    // A-16 实证补充：重推理模型（reasoning_content 先吃预算）在 2048 下正文全被
    // 推理挤空（2026-12-09 openpangu 实测空回复）。默认提到 16384 给推理留正文空间；
    // 服务端 schema 上限 1,048,576 仍兜底。
    //
    // 关于 max_completion_tokens：服务端 AgentRequestSchema 只有 maxTokens/temperature，
    // zod 4 的 z.object 会剥离未知字段（max_completion_tokens 根本到不了上游），且
    // buildChatBody 硬编码发送 max_tokens。故这里保留 maxTokens 字段，不臆造服务端不认的
    // 新字段；让 o 系列真正改用 max_completion_tokens 需要服务端 adapter 配套改动
    // （不在本次独占文件范围内），此处仅做「省略 temperature」这一侧的安全修复。
    maxTokens: 16384,
  };
  if (settings.apiKey.trim()) request.apiKey = settings.apiKey.trim();
  // 自定义 Provider 的 Base URL 必须随请求透传——服务端 resolveBaseUrl 仅认请求内的值。
  if (settings.customBaseUrl?.trim()) request.customBaseUrl = settings.customBaseUrl.trim();
  // 思考深度档位：B 刀恒带所选档（缺省时后端 resolve 后同为 1，Provider 侧零差异）。
  // undefined 不写出 key —— 与 A/C 刀可选槽位的“缺省省略”写法保持一致。
  if (patch?.thinkingLevel !== undefined) request.thinkingLevel = patch.thinkingLevel;
  const merged: AgentStreamRequest = { ...request, ...patch };
  // patch（如 rerun/override）理论上可能带 temperature；对 o 系列一律剔除，保持「省略」语义。
  if (reasoning) delete merged.temperature;
  return merged;
}

/**
 * AC-10「从某步重跑」的请求体 patch（AUDIT-008 修复）。
 * 携带该步原参数作为 overrideArguments；无参数时仅 resumeFromCallId。
 */
export function rerunFromPatch(
  callId: string,
  overrideArguments?: Record<string, unknown>,
): Partial<AgentStreamRequest> {
  return overrideArguments === undefined
    ? { resumeFromCallId: callId }
    : { resumeFromCallId: callId, overrideArguments };
}