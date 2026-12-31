// 当前运行态 —— meta 事件驱动的运行参数 + done 收尾的成本信息
// 与消息/工具/审批存储解耦：占用条、Inspector、输入框各自订阅互不牵连

import { create } from 'zustand';
import type {
  AgentMetaPayload,
  AgentDonePayload,
  AgentStagePayload,
  ResumeConflict,
  RunReport,
  SandboxGrantRequest,
} from '../types';
import { bumpDetailSeq } from './serverSessionStore';
import type { RunDegradedSlot } from '../types/orchestration';

export interface RunMeta {
  sessionId: string;
  messageId?: string;
  provider: string;
  model: string;
  channel: 'native' | 'react';
  degraded: boolean;
  degradedReason: string | null;
  iteration: number;
  contextWindow?: number;
  estimatedPromptTokens?: number;
  toolCount?: number;
}

export interface RunState {
  streaming: boolean;
  meta: RunMeta | null;
  /** done 事件的任务成本（仅当次运行） */
  run: (AgentDonePayload & { elapsedMs: number }) | null;
  /** 流级错误（MISSING_API_KEY / UPSTREAM_* / NETWORK_ERROR） */
  error: { code: string; message: string } | null;
  /** R3：服务端阶段事件（connecting → upstream_first_byte → reasoning/content → done）。 */
  stage: AgentStagePayload | null;
  /** 客户端发出的请求时间，用于「已等待 N 秒」本地计时（不依赖服务端时钟）。 */
  acceptedAt: number | null;
  /** R6：RunState 汇报卡（仅「有实质变化才出」，或 RUN_REPORT_EVERY=1）。 */
  report: RunReport | null;
  /** 工作区外首次访问的目录授权请求（等待用户允许/拒绝）。 */
  pendingGrant: SandboxGrantRequest | null;
  /** F：当前 runId（阶段/汇报任一到达即记录），审计台按它取数。 */
  runId: string | null;
  /** T-12：上一轮 runId（beginRun 时快照），用于丢弃新一轮 stage 到达前迟到的旧 run_report。 */
  previousRunId: string | null;
  /** F：阶段序列（右栏「它现在在干什么」），最多保留 30 条。 */
  stageHistory: AgentStagePayload[];
  /** F：续跑冲突态（C 的 409 结果），非空时展示冲突清单。 */
  resumeConflict: { runId: string; conflicts: ResumeConflict[] } | null;
  /** A：本 run 的槽位降级事实（按 slot 去重，仅保留最近一条；缺省空数组）。 */
  degradedSlots: RunDegradedSlot[];

  beginRun: () => void;
  applyStage: (stage: AgentStagePayload) => void;
  applyMeta: (meta: AgentMetaPayload) => void;
  applyDone: (done: AgentDonePayload, elapsedMs: number) => void;
  applyRunReport: (report: RunReport) => void;
  applySlotDegraded: (slot: RunDegradedSlot) => void;
  setPendingGrant: (grant: SandboxGrantRequest | null) => void;
  setResumeConflict: (conflict: { runId: string; conflicts: ResumeConflict[] } | null) => void;
  failRun: (error: { code: string; message: string }) => void;
  reset: () => void;
}

export const useRunStore = create<RunState>((set) => ({
  streaming: false,
  meta: null,
  run: null,
  error: null,
  stage: null,
  acceptedAt: null,
  report: null,
  pendingGrant: null,
  runId: null,
  previousRunId: null,
  stageHistory: [],
  resumeConflict: null,
  degradedSlots: [],

  beginRun: () => {
    // FIX: H-3 — 新 run 启动前递增 detailSeq，使在途的 reconcileAfterRun/selectSession 失效，
    // 防止其晚到覆盖本轮已 appendLocalMessage 的本地消息。
    bumpDetailSeq();
    return set((state) => ({
      streaming: true,
      run: null,
      error: null,
      stage: null,
      acceptedAt: Date.now(),
      report: null,
      pendingGrant: null,
      runId: null,
      previousRunId: state.runId,
      stageHistory: [],
      resumeConflict: null,
      degradedSlots: [],
    }));
  },

  applyStage: (stage) =>
    set((state) => {
      // 单调守卫：上一轮的迟到 stage 帧（旧流在 beginRun 之后、新流首个 stage 之前到达）
      // 不得改写本轮 runId，否则审计台会取到上一轮的 runId（NEW22 S-05）。
      if (state.runId && stage.runId && stage.runId !== state.runId) return state;
      const nextHistory = [...state.stageHistory, stage].slice(-30);
      return { stage, runId: stage.runId ?? state.runId, stageHistory: nextHistory };
    }),

  applyMeta: (meta) =>
    set({
      meta: {
        sessionId: meta.sessionId,
        messageId: meta.messageId,
        provider: meta.provider,
        model: meta.model,
        channel: meta.channel,
        degraded: meta.degraded ?? false,
        degradedReason: meta.degradedReason ?? null,
        iteration: meta.iteration ?? 1,
        contextWindow: meta.contextWindow,
        estimatedPromptTokens: meta.estimatedPromptTokens,
        toolCount: meta.toolCount,
      },
    }),

  // acceptedAt 必须一并清空：它只在 beginRun/reset 里变，而正常 done 路径不调 reset，
  // 任何以 acceptedAt 为基准的「已等待 N 秒」计时会在运行结束后继续累加（NEW22 S-07）。
  // FIX: M-13 — done/error 收尾时清 pendingGrant，已结束的 run 不应再挂着授权条。
  applyDone: (done, elapsedMs) =>
    set({ streaming: false, acceptedAt: null, pendingGrant: null, run: { ...done, elapsedMs } }),

  applyRunReport: (report) =>
    set((state) => {
      // T-12：新一轮 streaming 期间丢弃上一轮迟到的 run_report（含新 runId 到达前的空档）。
      if (state.streaming && report.runId === state.previousRunId) return state;
      if (state.streaming && state.runId && report.runId !== state.runId) return state;
      return {
        report,
        runId: report.runId,
        // 报告里的降级事实可能晚于 SSE 帧到达；有则以报告为准补齐，避免状态条丢失。
        degradedSlots: report.degradedSlots?.length ? report.degradedSlots : state.degradedSlots,
      };
    }),

  applySlotDegraded: (slot) =>
    set((state) => ({
      // 同一槽位只保留最近一条：状态条不该堆叠同一原因的历史帧。
      degradedSlots: [...state.degradedSlots.filter((item) => item.slot !== slot.slot), slot],
    })),

  setPendingGrant: (pendingGrant) => set({ pendingGrant }),

  setResumeConflict: (resumeConflict) => set({ resumeConflict }),

  // FIX: M-13 — failRun 同样清 pendingGrant。
  failRun: (error) => set({ streaming: false, acceptedAt: null, pendingGrant: null, error }),

  reset: () =>
    set({
      streaming: false,
      meta: null,
      run: null,
      error: null,
      stage: null,
      acceptedAt: null,
      report: null,
      pendingGrant: null,
      runId: null,
      previousRunId: null,
      stageHistory: [],
      resumeConflict: null,
      degradedSlots: [],
    }),
}));
