/** 输入区共享状态：执行方式 + 思考深度档位 + 外部插件/推荐填入的草稿。 */
import { create } from 'zustand';
import { DEFAULT_THINKING_LEVEL, type ThinkingLevel } from '../types/orchestration';

export type ExecutionMode = 'plan' | 'goal';

interface ComposerState {
  executionMode: ExecutionMode;
  setExecutionMode: (mode: ExecutionMode) => void;
  /** 思考深度档位（会话级）。切会话/刷新时由后端回显同步。 */
  thinkingLevel: ThinkingLevel;
  /** setter 入参锁死为四档联合类型，天然拒绝越界/非整数（闸门-1 前端侧）。 */
  setThinkingLevel: (level: ThinkingLevel) => void;
  /** 插件/推荐写入的草稿；AgentInput 消费后清空，不自动发送。 */
  draft: string;
  setDraft: (draft: string) => void;
}

export const useComposerStore = create<ComposerState>((set) => ({
  executionMode: 'goal',
  setExecutionMode: (executionMode) => set({ executionMode }),
  thinkingLevel: DEFAULT_THINKING_LEVEL,
  setThinkingLevel: (thinkingLevel) => set({ thinkingLevel }),
  draft: '',
  setDraft: (draft) => set({ draft }),
}));
