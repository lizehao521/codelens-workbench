// AgentWorkbench —— 中栏主工作台（spec §7）：发送编排（本地校验→占位→SSE→reconcile）+ AC-10 干预（打断/重试/从某步重跑/改参数）。

import { useCallback, useRef, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { AgentStreamRequest, SessionMessageRow, Task } from '../../types';
import { buildAgentStreamRequest, rerunFromPatch } from '../../lib/agent-request';
import { useServerSessionStore } from '../../stores/serverSessionStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useUiStore } from '../../stores/uiStore';
import { useRunStore } from '../../stores/runStore';
import { useApprovalStore } from '../../stores/approvalStore';
import { useAgentStream } from '../../hooks/useAgentStream';
import { useComposerStore } from '../../stores/composerStore';
import { abortAgentRun } from '../../services/api';
import { createId } from '../../lib/format';
import { loadDeviceToken } from '../../lib/device-store';
import { ContextOccupancyBar } from './ContextOccupancyBar';
import { AgentMessageList } from './AgentMessageList';
import { AgentInput } from './AgentInput';
import { RunStageBanner } from './RunStageBanner';
import { RunReportCard } from './RunReportCard';
import { resolveFailureTrio } from './FailureTrioPanel';
import { ResumeConflictCard } from './ResumeConflictCard';
import { AuditView } from './AuditView';
import { SandboxGrantBar } from './SandboxGrantBar';
import { ComposerToolbar } from './ComposerToolbar';
import { GovernanceCenterView } from '../kernel/GovernanceCenterView';
import { withOrchestration } from '../../stores/orchestrationStore';
import { WorkbenchEmpty } from './WorkbenchEmpty';

/** 错误的可行动指引：上游不可用时给出「哪类错误 + 建议动作 + 一键去配 Key」。 */
interface ErrorGuidance {
  hint: string;
  action: string;
}

/**
 * 把错误码/文案归类成用户能照做的下一步。
 * 返回 null 表示这条错误不需要用户改配置（如工具参数校验失败），只展示原文。
 */
function guidanceFor(code: string, message: string): ErrorGuidance | null {
  if (code === 'CONFIG_ERROR') {
    return { hint: '这是本地配置问题，补齐设置后再发送即可。', action: '去设置补全' };
  }
  if (code === 'MISSING_API_KEY' || /认证失败|鉴权|无效.{0,6}key|401|403/i.test(message)) {
    return { hint: '当前上游拒绝了这份凭据。到「设置 → Provider」更新 API Key；若是免费试用，配自己的 Key 即可自由切换上游。', action: '去配置自己的 Key' };
  }
  if (code === 'NOT_FOUND' || /HTTP_40[34]|模型不存在|没有该模型|model.?(not.?found|unknown|does.?not.?exist)/i.test(message)) {
    return { hint: '上游不认识当前模型。试用期的上游与模型由服务端固定；需要换模型请自带 Key。', action: '去配置自己的 Key' };
  }
  if (code === 'UPSTREAM_TIMEOUT' || /超时|timeout/i.test(message)) {
    return { hint: '上游在限定时间内没有响应（不是本地故障）。可直接重试，或到设置换上游 / 调大超时（UPSTREAM_TIMEOUT_MS）。', action: '去配置自己的 Key' };
  }
  if (code === 'NETWORK_ERROR' || /无法连接|网络不可达|fetch failed|ECONN/i.test(message)) {
    return { hint: '本机到上游的网络不可达。先确认网络/代理，再把 Base URL 换成你能访问的端点。', action: '去配置自己的 Key' };
  }
  if (code === 'BUDGET_EXCEEDED' || /试用额度|额度已用完/i.test(message)) {
    return { hint: '今日免费试用次数已用完；配置自己的 API Key 后可继续使用（不受每日次数限制）。', action: '去配置自己的 Key' };
  }
  return null;
}

export function AgentWorkbench() {
  const session = useServerSessionStore((s) => s.sessions.find((x) => x.id === s.activeSessionId) ?? null);
  const messages = useServerSessionStore((s) => s.messages);
  const createOnServer = useServerSessionStore((s) => s.createOnServer);
  const renameOnServer = useServerSessionStore((s) => s.renameOnServer);
  const appendLocalMessage = useServerSessionStore((s) => s.appendLocalMessage);
  const removeLocalMessagesFrom = useServerSessionStore((s) => s.removeLocalMessagesFrom);
  const settings = useSettingsStore((s) => s.settings);
  const streaming = useRunStore((s) => s.streaming);
  const { error, start, abort } = useAgentStream();
  const resetApprovals = useApprovalStore((s) => s.reset);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [taskKind, setTaskKind] = useState<Task | null>(null);
  const setSettingsOpen = useUiStore((s) => s.setSettingsOpen);
  const showRecoveryCode = useUiStore((s) => s.showRecoveryCode);
  // 主视图由左侧能力导航控制（会话 / 审计台），本组件不再维护第二份状态。
  const workspaceView = useUiStore((s) => s.workspaceView);
  const runId = useRunStore((s) => s.runId);
  // 错误条按「码 + 文案」归类：认证/模型不存在/超时/网络/额度 → 都给可行动入口
  const errorBar = sessionError ? { code: 'CONFIG_ERROR', message: sessionError } : error;
  const errorGuidance = errorBar ? guidanceFor(errorBar.code, errorBar.message) : null;
  const reportHasTrio = useRunStore((st) => (st.report ? resolveFailureTrio(st.report) !== null : false));
  // 错误条的一键恢复按钮与提示文案共用同一可见条件，避免文案引导点击不存在的按钮。
  const canRetryFromErrorBar = errorBar !== null && !reportHasTrio && errorBar.code !== 'CONFIG_ERROR';
  const recoveringRef = useRef(false);

  const buildRequest = useCallback((message: string, sessionId: string, patch?: Partial<AgentStreamRequest>) =>
    buildAgentStreamRequest(settings, message, sessionId, withOrchestration(patch)), [settings]);

  /** 确保有会话：无则先创建（恢复码由 AppShell 统一弹示） */
  const ensureSession = useCallback(async (): Promise<string | null> => {
    if (session) return session.id;
    try {
      const created = await createOnServer({ provider: settings.provider, model: settings.model });
      // 与侧栏「新建会话」一致：恢复码只在创建时明文一次，必须立刻弹窗，不能丢。
      showRecoveryCode(created.recoveryCode);
      return created.session.id;
    } catch (err) {
      setSessionError(err instanceof Error ? err.message : '会话创建失败');
      return null;
    }
  }, [session, createOnServer, settings.provider, settings.model, showRecoveryCode]);

  const runTask = useCallback(
    async (text: string, patch?: Partial<AgentStreamRequest>, dropFromMessageId?: string): Promise<void> => {
      if (streaming) return;
      setSessionError(null);
      // 防御：model 为空（理论上已被 settingsStore 保证非空，此处兜底避免裸服务端校验报错）
      if (!useSettingsStore.getState().settings.model.trim()) {
        setSessionError('请先选择模型（或在自定义 Provider 下填写模型名称）');
        return;
      }
      // 防御：自定义 Provider 缺 Base URL 时本地即拦截，避免服务端抛内部错误
      const current = useSettingsStore.getState().settings;
      if (current.provider === 'custom' && !current.customBaseUrl?.trim()) {
        setSessionError('自定义 Provider 需要先填写 Base URL（设置 → Provider → Base URL）');
        return;
      }
      const sessionId = await ensureSession();
      if (!sessionId) return;

      // AC-10 resume：本地同步回退（服务端也会 markSkippedFrom + deleteAfter）
      if (dropFromMessageId) removeLocalMessagesFrom(dropFromMessageId);
      const baseSeq = useServerSessionStore.getState().messages.length; // NEW23 C-01/C-02：闭包快照已过期
      const now = Date.now();
      const userMessage: SessionMessageRow = {
        id: createId('msg'),
        seq: baseSeq + 1,
        role: 'user',
        content: text,
        segments: [{ type: 'text', text }],
        tokens: 0,
        isSummary: false,
        createdAt: now,
        status: 'done',
      };
      const assistantMessage: SessionMessageRow = {
        id: createId('msg'),
        seq: baseSeq + 2,
        role: 'assistant',
        content: '',
        segments: [],
        tokens: 0,
        isSummary: false,
        createdAt: now + 1,
        status: 'streaming',
      };
      appendLocalMessage(userMessage);
      appendLocalMessage(assistantMessage);

      const isFirst = baseSeq === 0;
      if (isFirst) {
        const title = text.split('\n')[0].trim().slice(0, 20) || '新会话';
        void renameOnServer(sessionId, title);
      }

      // 干预运行复用同一循环：resumeFromCallId / overrideArguments 只是请求体字段
      await start(buildRequest(text, sessionId, patch), { messageId: assistantMessage.id });
    },
    [
      streaming,
      ensureSession,
      messages.length,
      appendLocalMessage,
      removeLocalMessagesFrom,
      renameOnServer,
      buildRequest,
      start,
    ],
  );

  const triggerRecovery = useCallback(async (prompt: string) => {
    if (streaming || recoveringRef.current) return;
    recoveringRef.current = true;
    try {
      await runTask(prompt || '继续未完成的任务', { taskKind: taskKind ?? undefined, executionMode: useComposerStore.getState().executionMode, thinkingLevel: useComposerStore.getState().thinkingLevel });
    } finally { recoveringRef.current = false; }
  }, [streaming, runTask, taskKind]);

  const handleSend = useCallback(
    (text: string) => {
      void runTask(text, { taskKind: taskKind ?? undefined, executionMode: useComposerStore.getState().executionMode, thinkingLevel: useComposerStore.getState().thinkingLevel });
    },
    [runTask, taskKind],
  );

  /** AC-10 单步重试：从该 callId 重跑（服务端将其后步骤置 skipped） */
  const handleRetryStep = useCallback(
    (callId: string) => {
      void runTask(`重试工具调用 ${callId}`, { resumeFromCallId: callId });
    },
    [runTask],
  );

  /** AC-10 从某步重跑：同参数重跑该步及其后继（携带该步原参数为 overrideArguments） */
  const handleRerunFrom = useCallback(
    (callId: string, overrideArguments?: Record<string, unknown>) => {
      void runTask(`从调用 ${callId} 起重跑`, rerunFromPatch(callId, overrideArguments));
    },
    [runTask],
  );

  const handleStop = useCallback(() => {
    abort();
    resetApprovals();
    // P1-6：服务端直停。本地 abort() 依赖「断开→res.close」间接停 run；
    // 显式 POST /agent/abort 不等 TCP 关闭传播，跨标签页时也是唯一入口。
    // 服务端按会话归属校验设备令牌（缺令牌恒 403）：先取该会话专属令牌（含 legacy 兜底），
    // 再回落 store 里当前会话令牌（localStorage 写失败时的内存兜底）；失败仅提示。
    const sid = useServerSessionStore.getState().activeSessionId;
    if (sid) {
      const token = loadDeviceToken(sid) ?? useServerSessionStore.getState().deviceToken;
      void abortAgentRun(sid, token).catch((err) => {
        console.debug('[workbench] 服务端中止请求失败（本地已 abort）:', err);
        useUiStore.getState().pushToast({ message: '本地已停止，但服务端未确认中止，后台任务可能仍在运行；请刷新会话确认。', variant: 'error' });
      });
    }
    // BUG-4：中止后刷新侧栏消息计数（服务端已落盘 messageCount）
    void useServerSessionStore.getState().loadList();
  }, [abort, resetApprovals]);

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-bg-primary">
      {workspaceView === 'governance' ? (
        <GovernanceCenterView />
      ) : workspaceView === 'audit' ? (
        <AuditView runId={runId} />
      ) : (
        <>
      <ContextOccupancyBar />

      <AgentMessageList
        messages={messages}
        onRetryStep={handleRetryStep}
        onRerunFrom={handleRerunFrom}
        busy={streaming}
        empty={
          <WorkbenchEmpty
            onPick={handleSend}
            hasKey={!!settings.apiKey.trim()}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        }
      />

      {/* 错误条：完整展示多行引导 + 错误码 + 建议动作（上游不可用时不白屏、不裸报错） */}
      {errorBar && (
        <div role="alert" className="shrink-0 border-t border-danger bg-danger-subtle px-3 py-2">
          <div className="flex items-start gap-2">
            <TriangleAlert size={13} className="mt-0.5 shrink-0 text-danger" />
            <div className="min-w-0 flex-1">
              <p className="whitespace-pre-line text-xs leading-relaxed text-danger">{errorBar.message}</p>
              {errorBar.code !== 'CONFIG_ERROR' && (
                <p className="mt-0.5 text-[11px] text-text-secondary">错误代码：{errorBar.code}</p>
              )}
              <p className="mt-1 whitespace-pre-line text-[11px] leading-relaxed text-text-secondary">
                下一步：{errorGuidance?.hint ?? (canRetryFromErrorBar ? '可点击「一键恢复重试」在当前会话继续未完成任务；若反复失败请先按上方错误代码排查原因。' : '请先按上方错误代码与错误信息排查后再重试。')}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap justify-end gap-1">
              {canRetryFromErrorBar && (
                <button type="button" disabled={streaming} onClick={() => void triggerRecovery('上一轮运行因错误中断，请在当前会话盘点已完成进度并继续未完成的任务；若因参数错误失败请先修正参数。')} className="rounded border border-danger px-2 py-0.5 text-xs font-medium text-danger transition-colors duration-150 hover:bg-danger hover:text-bg-primary disabled:opacity-50">
                  一键恢复重试
                </button>
              )}
              {errorGuidance && (
                <button type="button" onClick={() => setSettingsOpen(true)} className="rounded border border-danger px-2 py-0.5 text-xs text-danger transition-colors duration-150 hover:bg-danger hover:text-bg-primary">
                  {errorGuidance.action}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* R3：阶段与等待计时（连接上游 / 已响应 / 生成中），超时升级提示 + 中止入口 */}
      <RunStageBanner onAbort={handleStop} />
      <SandboxGrantBar />
      {/* C/F：续跑冲突态（只展示与阻止，不自动覆盖） */}
      <ResumeConflictCard />
      <RunReportCard disabled={streaming} onRecover={(trio) => void triggerRecovery(trio.recovery.prompt)} />

      {/* 输入区工具条：任务模式/执行方式/思考深度折叠为一行摘要，点击展开 */}
      <ComposerToolbar taskKind={taskKind} onTaskKindChange={setTaskKind} disabled={streaming} />

      <AgentInput onSend={handleSend} onStop={handleStop} streaming={streaming} />
        </>
      )}

    </div>
  );
}


