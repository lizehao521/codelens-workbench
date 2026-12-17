// 请求构造纯函数（AUDIT-006 修复）：taskKind 真正进入请求体，且可对偶测试。
import type { AgentStreamRequest, Settings, Task } from '../types';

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
  const request: AgentStreamRequest = {
    sessionId,
    provider: settings.provider,
    model: settings.model,
    message,
    channelMode: settings.channelMode ?? 'auto',
    temperature: 0.3,
    // A-16 实证补充：重推理模型（reasoning_content 先吃预算）在 2048 下正文全被
    // 推理挤空（2026-12-09 openpangu 实测空回复）。默认提到 16384 给推理留正文空间；
    // 服务端 schema 上限 1,048,576 仍兜底。
    maxTokens: 16384,
  };
  if (settings.apiKey.trim()) request.apiKey = settings.apiKey.trim();
  // 自定义 Provider 的 Base URL 必须随请求透传——服务端 resolveBaseUrl 仅认请求内的值。
  if (settings.customBaseUrl?.trim()) request.customBaseUrl = settings.customBaseUrl.trim();
  // 思考深度档位：B 刀恒带所选档（缺省时后端 resolve 后同为 1，Provider 侧零差异）。
  // undefined 不写出 key —— 与 A/C 刀可选槽位的“缺省省略”写法保持一致。
  if (patch?.thinkingLevel !== undefined) request.thinkingLevel = patch.thinkingLevel;
  return { ...request, ...patch };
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