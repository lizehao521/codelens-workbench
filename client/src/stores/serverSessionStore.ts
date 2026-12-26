// 会话存储（v2.0 服务端持久化）—— 服务端 SQLite 是唯一事实源，本 store 是视图缓存
// 生命周期：loadList（GET /sessions）→ selectSession（GET /sessions/:id 详情重建 messages）
// 流式期间：appendLocalMessage / updateLocalMessage 只改内存，done 后以服务端为准可刷新
// AC-05：恢复码只在创建/重生成时明文一次；本 store 绝不持久化恢复码
// 自动恢复：检测到 SESSION_ACCESS_DENIED 时触发恢复码输入（重启后 deviceToken 失效场景）

import { create } from 'zustand';
import type { SessionMessageRow, ServerSession } from '../types';
import {
  createSession,
  deleteSession,
  getSessionDetail,
  listSessions,
  patchSession,
} from '../services/api';
import { ApiError } from '../services/api-http';
import { useToolCallStore } from './toolCallStore';
import { useComposerStore } from './composerStore';
import { normalizeThinkingLevel } from '../types/orchestration';
import { useUiStore } from './uiStore';
import {
  deleteDeviceTokenForSession,
  loadActiveSessionId,
  loadAllDeviceTokens,
  loadDeviceToken,
  saveActiveSessionId,
  saveDeviceToken,
} from '../lib/device-store';

export interface ServerSessionState {
  sessions: ServerSession[];
  activeSessionId: string | null;
  /** 当前会话的消息（ segments 结构，tool 段只存 callId） */
  messages: SessionMessageRow[];
  deviceToken: string | null;
  listLoading: boolean;
  detailLoading: boolean;
  /** 最近一次列表/详情错误（不弹 Toast，由 UI 决定） */
  lastError: string | null;

  loadList: () => Promise<void>;
  selectSession: (id: string) => Promise<void>;
  createOnServer: (input: { provider: string; model: string }) => Promise<{
    session: ServerSession;
    recoveryCode: string;
  }>;
  removeOnServer: (id: string) => Promise<void>;
  renameOnServer: (id: string, title: string) => Promise<void>;
  refreshDetail: () => Promise<void>;

  /** 流式回显：本地插入一条消息（不写服务端，done 后服务端已有权威数据） */
  appendLocalMessage: (message: SessionMessageRow) => void;
  updateLocalMessage: (messageId: string, patch: Partial<SessionMessageRow>) => void;
  /** AC-10 resume 本地回退：移除 messageId 及其后的消息 */
  removeLocalMessagesFrom: (messageId: string) => void;
  /** 流式收尾：用服务端权威数据覆盖本地（失败则保留本地） */
  reconcileAfterRun: () => Promise<void>;
}

/** E2：详情请求代次——并发 selectSession 时只认最后一次，过期响应丢弃。 */
let detailSeq = 0;

/** FIX: H-3 — 递增 detailSeq 作废在途的 selectSession/reconcileAfterRun，防止新 run 启动后旧 reconcile 覆盖本地消息。 */
export function bumpDetailSeq(): void {
  detailSeq++;
}

type StoreSet = (
  partial: Partial<ServerSessionState> | ((state: ServerSessionState) => Partial<ServerSessionState>),
) => void;
type StoreGet = () => ServerSessionState;

async function loadListAction(set: StoreSet, get: StoreGet): Promise<void> {
  const activeId = get().activeSessionId;
  const token = loadDeviceToken(activeId);
  set({ listLoading: true, lastError: null, deviceToken: token });
  try {
    // BUG-8：服务端列表按单一令牌哈希过滤，方案 A 时期每会话独立令牌会让
    // 一次查询只剩 1 个会话（实测：刷新后侧栏只剩当前会话）。聚合本设备全部
    // 已知令牌（_legacy + 每会话映射，见 device-store.loadAllDeviceTokens）
    // 逐个查询、按 id 去重合并，侧栏才能看到本设备名下的全部会话。
    const merged = new Map<string, ServerSession>();
    for (const t of loadAllDeviceTokens()) {
      const data = await listSessions(t);
      for (const s of data.items) merged.set(s.id, s);
    }
    const items = [...merged.values()].sort((a, b) => b.updatedAt - a.updatedAt);
    set({ sessions: items, listLoading: false });
    const active = get().activeSessionId;
    if (active && items.some((s) => s.id === active)) {
      await get().selectSession(active);
    } else if (items.length > 0) {
      await get().selectSession(items[0].id);
    } else {
      detailSeq++; // E4-F1（B 端补充）：空列表分支同样作废在途详情
      set({ activeSessionId: null, messages: [] });
      useToolCallStore.getState().reset();
      saveActiveSessionId(null);
    }
  } catch (err) {
    const isAccessDenied = err instanceof ApiError && err.code === 'SESSION_ACCESS_DENIED';
    if (isAccessDenied) {
      // 设备令牌不匹配（如服务端重启后），触发自动恢复模式
      useUiStore.getState().startAutoRecovery();
    }
    set({
      listLoading: false,
      lastError: err instanceof Error ? err.message : '会话列表加载失败',
    });
  }
}

async function selectSessionAction(set: StoreSet, get: StoreGet, id: string): Promise<void> {
  const reqId = ++detailSeq; // E2：并发选会话只认最后一次请求
  const prevPersisted = loadActiveSessionId();
  const prevActive = get().activeSessionId;
  // 加载该会话专属的 deviceToken
  const token = loadDeviceToken(id);
  set({ detailLoading: true, activeSessionId: id, lastError: null, deviceToken: token });
  try {
    const detail = await getSessionDetail(id, token);
    if (reqId !== detailSeq) return; // 过期响应：期间又选了别的会话
    saveActiveSessionId(id); // X1：成功才持久化指针（失败不把重载指向坏会话）
    // P1-6：详情里的 toolCalls 是工具审计链的权威数据——messages 的 tool 段
    // 只存 callId，不在此水合 toolCallStore，刷新/跨设备恢复后卡片全部渲染 null。
    useToolCallStore.getState().hydrate(detail.toolCalls ?? []);
    set({
      // 落库的 reasoning_content 还原为界面使用的 reasoningText，刷新/reconcile 后推理块不丢。
      messages: detail.messages.map((m) =>
        !m.reasoningText && m.reasoningContent ? { ...m, reasoningText: m.reasoningContent } : m,
      ),
      sessions: detail.session
        ? get().sessions.map((s) => (s.id === id ? { ...s, ...detail.session } : s))
        : get().sessions,
      detailLoading: false,
    });
    // B 刀：会话切换后把后端 thinking_level 同步进输入区 store，不残留上一会话选择；
    // 后端未返回或值异常时 normalizeThinkingLevel 回退默认档 1，不阻断会话恢复。
    if (detail.session) {
      useComposerStore.getState().setThinkingLevel(normalizeThinkingLevel(detail.session.thinkingLevel));
    }
  } catch (err) {
    if (reqId !== detailSeq) return; // E2：过期失败不再覆盖新会话状态
    const isAccessDenied = err instanceof ApiError && err.code === 'SESSION_ACCESS_DENIED';
    if (isAccessDenied) {
      // 设备令牌不匹配（如服务端重启后），触发自动恢复模式，传入会话 ID
      useUiStore.getState().startAutoRecovery(id);
    }
    saveActiveSessionId(prevPersisted); // X1（E4-B-F3 闭环）：失败回退持久指针
    // 刷新当前会话（reconcileAfterRun）失败时保留已渲染的消息/工具卡：一次瞬时网络错误
    // 不应抹掉刚生成的回答。只有切换到其它会话失败才清空旧视图。
    const isRefresh = id === prevActive || id === prevPersisted;
    if (isRefresh) {
      set({
        activeSessionId: prevActive ?? prevPersisted,
        detailLoading: false,
        lastError: err instanceof Error ? err.message : '会话详情加载失败',
      });
      return;
    }
    // FIX: M-14 — 失败路径同样回滚内存 activeSessionId，否则内存与持久化值脱节。
    // 失败也清空工具存储：残留的上个会话卡片会错挂到新会话的消息上
    useToolCallStore.getState().reset();
    set({
      activeSessionId: prevPersisted,
      messages: [], // E4-F2：失败不留上个会话的消息（避免与清空的工具卡错配）
      detailLoading: false,
      lastError: err instanceof Error ? err.message : '会话详情加载失败',
    });
  }
}

async function createOnServerAction(
  set: StoreSet,
  get: StoreGet,
  input: { provider: string; model: string },
): Promise<{ session: ServerSession; recoveryCode: string }> {
  detailSeq++; // E4-F1：新建会话作废在途 selectSession 响应，旧详情不得覆盖新会话视图
  // BUG-8（方案 B）：创建时携带现有设备令牌，服务端复用同一令牌——新会话与
  // 既有会话共享令牌，列表按令牌聚合时不再分裂。首次创建（本设备尚无任何
  // 令牌）时缺省携带，由服务端新签发并在下面确立为 _legacy 兜底令牌。
  const presented = loadDeviceToken() ?? get().deviceToken;
  const data = await createSession(input, presented);
  if (data.deviceToken) {
    // 保存新会话的专属 deviceToken（复用场景下与 presented 相同）
    saveDeviceToken(data.deviceToken, data.session.id);
    // 首次创建：把服务端新签发的令牌确立为设备兜底令牌，后续创建持续复用
    if (!presented) saveDeviceToken(data.deviceToken, null);
    set({ deviceToken: data.deviceToken });
  }
  set((state) => ({
    sessions: [data.session, ...state.sessions],
    activeSessionId: data.session.id,
    messages: [],
  }));
  useToolCallStore.getState().reset();
  saveActiveSessionId(data.session.id);
  return { session: data.session, recoveryCode: data.recoveryCode };
}

async function removeOnServerAction(set: StoreSet, get: StoreGet, id: string): Promise<void> {
  detailSeq++; // E4-F1：删除会话同样作废在途详情
  // 多令牌历史数据下必须用目标会话自己的 token，否则拿当前会话 token 删别的会话会 403。
  await deleteSession(id, loadDeviceToken(id));
  // BUG-4：服务端删除成功后，一并清理本设备该会话的令牌映射（否则 localStorage 只增不减）
  deleteDeviceTokenForSession(id);
  const rest = get().sessions.filter((s) => s.id !== id);
  const wasActive = get().activeSessionId === id;
  const nextActive = rest[0]?.id ?? null;
  // 预加载下一个会话的 token（若存在）
  const nextToken = nextActive ? loadDeviceToken(nextActive) : null;
  set((state) => ({
    sessions: rest,
    activeSessionId: state.activeSessionId === id ? nextActive : state.activeSessionId,
    messages: state.activeSessionId === id ? [] : state.messages,
    deviceToken: state.activeSessionId === id ? nextToken : state.deviceToken,
  }));
  if (wasActive) useToolCallStore.getState().reset();
  // FIX: M-15 — 仅当删除的是活跃会话时才写入持久指针，否则篡改非活跃会话的活跃指针。
  if (wasActive) saveActiveSessionId(nextActive);
  if (nextActive) await get().selectSession(nextActive);
}

async function renameOnServerAction(set: StoreSet, get: StoreGet, id: string, title: string): Promise<void> {
  // 乐观更新，失败回滚
  const prev = get().sessions.find((s) => s.id === id);
  set({ sessions: get().sessions.map((s) => (s.id === id ? { ...s, title } : s)) });
  try {
    const data = await patchSession(id, { title }, loadDeviceToken(id));
    set({ sessions: get().sessions.map((s) => (s.id === id ? { ...s, ...data.session } : s)) });
  } catch {
    if (prev) set({ sessions: get().sessions.map((s) => (s.id === id ? prev : s)) });
  }
}

async function refreshDetailAction(get: StoreGet): Promise<void> {
  const id = get().activeSessionId;
  if (!id) return;
  await get().selectSession(id);
}

async function reconcileAfterRunAction(get: StoreGet): Promise<void> {
  await get().refreshDetail();
}

export const useServerSessionStore = create<ServerSessionState>((set, get) => ({
  sessions: [],
  activeSessionId: loadActiveSessionId(),
  messages: [],
  deviceToken: loadDeviceToken(loadActiveSessionId()),
  listLoading: false,
  detailLoading: false,
  lastError: null,

  loadList: () => loadListAction(set, get),
  selectSession: (id) => selectSessionAction(set, get, id),
  createOnServer: (input) => createOnServerAction(set, get, input),
  removeOnServer: (id) => removeOnServerAction(set, get, id),
  renameOnServer: (id, title) => renameOnServerAction(set, get, id, title),
  refreshDetail: () => refreshDetailAction(get),

  appendLocalMessage: (message) => set((state) => ({ messages: [...state.messages, message] })),

  updateLocalMessage: (messageId, patch) =>
    set((state) => ({
      messages: state.messages.map((m) => (m.id === messageId ? { ...m, ...patch } : m)),
    })),

  removeLocalMessagesFrom: (messageId) =>
    set((state) => {
      const idx = state.messages.findIndex((m) => m.id === messageId);
      if (idx === -1) return state;
      return { messages: state.messages.slice(0, idx) };
    }),

  reconcileAfterRun: () => reconcileAfterRunAction(get),
}));

/** 当前会话（响应式） */
export function useActiveServerSession(): ServerSession | null {
  return useServerSessionStore((s) => s.sessions.find((x) => x.id === s.activeSessionId) ?? null);
}