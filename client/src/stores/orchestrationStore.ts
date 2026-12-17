/**
 * 模型编排的客户端配置持久化。
 *
 * 存储分两层（审计 P2 修复：密钥不进 localStorage）：
 *  - 非密钥配置（provider/model/baseUrl）→ localStorage（codeagent.orchestration.v1）；
 *  - API Key → sessionStorage（codeagent.orchestration.keys.v1，随标签页关闭失效）。
 * 两层都不进 sessions 表（A-2）。
 *
 * 为什么不用 settingsStore：编排配置是「每次运行可变的实验开关」，
 * 与 Provider 凭据/主题的生命周期不同——混进 settings 会让「清空密钥」
 * 顺带清掉编排，或反之。独立 store + 独立存储键，回滚面最小。
 */

import { create } from 'zustand';
import type { AgentStreamRequest } from '../types';
import type { ReasonerSetting, SlotConfig } from '../types/orchestration';

const STORAGE_KEY = 'codeagent.orchestration.v1';
/** 密钥单独存放：sessionStorage（随标签页关闭失效），泄露面小于 localStorage。 */
const KEY_STORAGE_KEY = 'codeagent.orchestration.keys.v1';

interface PersistedOrchestration {
  /** 修饰槽（Refine）。null = 未启用（缺省零回归的开关）。 */
  refine: SlotConfig | null;
  /** 思考槽（Reasoner）：关闭 / 跟随 / 指定（后端「关闭」与「跟随」等价）。 */
  reasoner: ReasonerSetting;
}

/** 只认「provider 与 model 都非空」的配置；残缺值一律视为未启用。 */
function normalize(raw: unknown): SlotConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Record<string, unknown>;
  const provider = typeof candidate.provider === 'string' ? candidate.provider.trim() : '';
  const model = typeof candidate.model === 'string' ? candidate.model.trim() : '';
  if (!provider || !model) return null;
  // v1.1：跨 Provider 思考槽的 Base URL 与密钥（可选；旧缓存无此二字段即缺省）。
  const baseUrl = typeof candidate.baseUrl === 'string' ? candidate.baseUrl.trim() : '';
  const apiKey = typeof candidate.apiKey === 'string' ? candidate.apiKey.trim() : '';
  return { provider, model, ...(baseUrl ? { baseUrl } : {}), ...(apiKey ? { apiKey } : {}) };
}

/** 思考槽多一种 'follow' 取值；其余按槽位配置归一化。 */
function normalizeReasoner(raw: unknown): ReasonerSetting {
  return raw === 'follow' ? 'follow' : normalize(raw);
}

/** localStorage 视图：剥离密钥（密钥只在 sessionStorage）。 */
function stripKey(cfg: SlotConfig | null): SlotConfig | null {
  if (!cfg) return null;
  return { provider: cfg.provider, model: cfg.model, ...(cfg.baseUrl ? { baseUrl: cfg.baseUrl } : {}) };
}

const EMPTY: PersistedOrchestration = { refine: null, reasoner: null };

function load(): PersistedOrchestration {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...EMPTY };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const state: PersistedOrchestration = {
      refine: normalize(parsed?.refine),
      reasoner: normalizeReasoner(parsed?.reasoner),
    };
    // 密钥从 sessionStorage 回填：localStorage 里永不出现密钥（审计 P2）。
    try {
      const rawKeys = sessionStorage.getItem(KEY_STORAGE_KEY);
      if (rawKeys) {
        const keys = JSON.parse(rawKeys) as Record<string, unknown>;
        const attach = (slot: 'refine' | 'reasoner', cfg: SlotConfig | null): void => {
          if (cfg && typeof keys[slot] === 'string' && keys[slot]) cfg.apiKey = keys[slot] as string;
        };
        attach('refine', state.refine);
        if (state.reasoner && state.reasoner !== 'follow') attach('reasoner', state.reasoner);
      }
    } catch {
      /* sessionStorage 不可用/损坏：密钥缺失，槽位仍可用（同 Provider 路径不依赖密钥）。 */
    }
    return state;
  } catch {
    // 私密模式 / 损坏值 / 配额异常：都退回「未启用」，绝不阻断会话。
    return { ...EMPTY };
  }
}

function persist(state: PersistedOrchestration): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      refine: stripKey(state.refine),
      reasoner: state.reasoner === 'follow' || state.reasoner === null ? state.reasoner : stripKey(state.reasoner),
    }));
    // 密钥进 sessionStorage：随标签页关闭失效，泄露面收敛（审计 P2）。
    const keys: Record<'refine' | 'reasoner', string> = { refine: '', reasoner: '' };
    if (state.refine?.apiKey) keys.refine = state.refine.apiKey;
    if (state.reasoner && state.reasoner !== 'follow' && state.reasoner.apiKey) keys.reasoner = state.reasoner.apiKey;
    try {
      sessionStorage.setItem(KEY_STORAGE_KEY, JSON.stringify(keys));
    } catch {
      /* sessionStorage 不可用：密钥仅本内存会话生效 */
    }
  } catch {
    /* 存储不可用：配置仅在本内存会话生效 */
  }
}

interface OrchestrationState extends PersistedOrchestration {
  setRefine: (config: SlotConfig | null) => void;
  setReasoner: (setting: ReasonerSetting) => void;
}

/**
 * 注意：模块加载时读取 localStorage。测试环境若无该全局对象（SSR/Node），
 * 用 typeof 守卫退回默认值，避免 import 期抛错。
 */
const initial: PersistedOrchestration = typeof localStorage === 'undefined' ? { ...EMPTY } : load();

export const useOrchestrationStore = create<OrchestrationState>((set) => ({
  ...initial,
  setRefine: (config) =>
    set((state) => {
      const next: PersistedOrchestration = { refine: normalize(config), reasoner: state.reasoner };
      persist(next);
      return next;
    }),
  setReasoner: (setting) =>
    set((state) => {
      const next: PersistedOrchestration = { refine: state.refine, reasoner: normalizeReasoner(setting) };
      persist(next);
      return next;
    }),
}));

/**
 * 把编排配置合并进请求 patch。
 * 未启用 / 跟随时不写对应键 —— 这是「缺省零回归」在前端的落点；
 * 发送那一刻读取（getState），避免 useCallback 闭包拿到旧配置。
 */
export function withOrchestration(patch?: Partial<AgentStreamRequest>): Partial<AgentStreamRequest> {
  const { refine, reasoner } = useOrchestrationStore.getState();
  const refinePatch = refine ? { refineProvider: refine.provider, refineModel: refine.model } : {};
  // 'follow' 与 null 都不发送：后端把二者都解析为「不产生独立调用」。
  const reasonerPatch =
    reasoner && reasoner !== 'follow'
      ? {
          reasonerProvider: reasoner.provider,
          reasonerModel: reasoner.model,
          // v1.1：跨 Provider 思考槽的 Base URL 与密钥（有值才发送；同 Provider 缺省零回归）。
          ...(reasoner.baseUrl ? { reasonerBaseUrl: reasoner.baseUrl } : {}),
          ...(reasoner.apiKey ? { reasonerApiKey: reasoner.apiKey } : {}),
        }
      : {};
  return { ...refinePatch, ...reasonerPatch, ...patch };
}
