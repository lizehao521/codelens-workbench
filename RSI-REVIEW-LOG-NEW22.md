# RSI 审查日志 NEW22 —— CodeLens 前端工作台（client/src）全栈工程审查

- 靶子：`client/src/`（React 19 + Vite 8 + zustand 5 + Tailwind 4）
- 模式：RSI 自我递归对抗（逐目录分阶段 → 发现即落盘 → 阶段末精炼重构 → 闸门自证）
- 阶段划分：① 组件层 ② 状态层 ③ 服务层 ④ 工具层 ⑤ 样式层 ⑥ 闸门审计（证据链）
- 严重度口径：**P0** = 可致白屏/数据错乱/安全边界失守；**P1** = 功能错误或不可恢复的体验断裂；**P2** = 一致性/可维护性/性能隐患
- 单阶段读文件上限 12（本轮实际：阶段① 9 / ② 5 / ③ 3 / ④ 3 / ⑤ 3 / ⑥ 1）

---

## 阶段 ① 组件层（components/agent、components/settings、components/layout、components/common）

### C-01 · P1 · 消息 `seq` 用陈旧闭包计算，重跑后序号重复
- **模块**：`components/agent/AgentWorkbench.tsx`
- **证据**：
  - `:145` `if (dropFromMessageId) removeLocalMessagesFrom(dropFromMessageId);`
  - `:150` `seq: messages.length + 1,`
  - `:161` `seq: messages.length + 2,`
  - `messages` 来自 `:86` `const messages = useServerSessionStore((s) => s.messages);`，是**本次渲染的闭包快照**。
- **问题**：`removeLocalMessagesFrom` 已经把 store 里的消息截断，但 `messages.length` 仍是截断前的值。于是「从第 N 步重跑」插入的两条新消息 `seq` 会与保留下来的历史消息**重号**；服务端按 `seq` 排序渲染时顺序错乱。
- **修法**：`seq` 必须从**变更后的权威状态**取：`const base = useServerSessionStore.getState().messages.length;`，再 `base + 1 / base + 2`。

### C-02 · P1 · `isFirst` 同样读陈旧闭包，首条消息可能不触发自动命名
- **模块**：`components/agent/AgentWorkbench.tsx`
- **证据**：`:173` `const isFirst = messages.length === 0;` → `:174-177` 据此 `renameOnServer(sessionId, title)`
- **问题**：与 C-01 同源。若本次是「清空后重跑」（`dropFromMessageId` 指向首条），store 已空但闭包里 `messages.length > 0`，自动命名被跳过，会话永远停在「新会话」。
- **修法**：与 C-01 合并，统一用 `getState()` 读一次 `base`，`isFirst = base === 0`。

### C-03 · P2 · `runTask` 在流式中静默 return，用户点击无任何反馈
- **模块**：`components/agent/AgentWorkbench.tsx`
- **证据**：`:128` `if (streaming) return;`
- **问题**：`AgentInput` 的发送按钮在 `streaming` 时已被 `disabled`，但 `WorkbenchEmpty` 的建议项（`:242` `onPick={handleSend}`）与任务模式按钮之外的入口仍可触发；命中后**无 toast、无日志、无状态变化**，表现为「点了没反应」。
- **修法**：改为 `pushToast({ message: '当前任务仍在运行，请先中止或等待完成', variant: 'info' })` 后 return。

### C-04 · P2 · `abortAgentRun` 外层 `.catch` 是死代码
- **模块**：`components/agent/AgentWorkbench.tsx`
- **证据**：`:224` `if (sessionId) void abortAgentRun(sessionId).catch(() => undefined);`
- **问题**：`services/stream.ts:243` 内部已是 `}).catch(() => undefined);`，返回的 Promise 永不 reject；外层 `.catch` 永不执行，读者会误以为这里还有一层兜底。
- **修法**：删掉外层 `.catch`，只留 `void abortAgentRun(sessionId);`。

### C-05 · P2 · 错误归类用裸数字正则，误分类风险
- **模块**：`components/agent/AgentWorkbench.tsx`
- **证据**：`:51` `/认证失败|鉴权|无效.{0,6}key|401|403/i.test(message)`；`:63` `/超时|timeout/i`；`:69` `/无法连接|网络不可达|fetch failed|ECONN/i`
- **问题**：`401`/`403` 未加边界，任何含这三个数字的文案（如「第 401 行参数校验失败」「工具返回 403 字节」）都会被判成「凭据被拒」，把用户引向错误的修复动作（去改 API Key）。
- **修法**：数字加词边界 `\b40[13]\b`，且**优先按 `code` 判定**，正则只作 `code` 缺失时的兜底。

### C-06 · P2 · 重试/重跑伪造一条 user 消息写入会话历史
- **模块**：`components/agent/AgentWorkbench.tsx`
- **证据**：`:204` `void runTask(\`重试工具调用 ${callId}\`, { resumeFromCallId: callId });`；`:212` `void runTask(\`从调用 ${callId} 起重跑\`, rerunFromPatch(...));`
- **问题**：`runTask` 无条件 `appendLocalMessage(userMessage)`（`:170`），于是「重试工具调用 call_abc」这类**系统指令**被当成用户发言写进 `messages`，并随下一次请求回灌给模型，污染上下文与审计链。
- **修法**：`runTask` 增加 `opts.synthetic?: boolean`，合成消息只用于占位不落 `messages`；或改为 `role: 'system'` 的独立段。

### C-07 · P1 · `AppShell` 里有一段空转 `useEffect`（死代码）
- **模块**：`components/layout/AppShell.tsx`
- **证据**：
  ```tsx
  // :50-55
  useEffect(() => {
    if (mobileTab === 'chat') {
      // nonce 变化由列表内部 effect 消费；这里保持引用以触发依赖
      void chatScrollNonce;
    }
  }, [mobileTab, chatScrollNonce]);
  ```
- **问题**：`void chatScrollNonce;` 是纯表达式，无副作用；整个 effect 不产生任何行为，只让 `AppShell` 在每次「跳到最新」时白白重渲染一次（`chatScrollNonce` 是 `AppShell` 的订阅项，`:37`）。注释自述「保持引用以触发依赖」——但触发依赖本身没有目的。
- **修法**：整段删除，同时把 `:37` 的 `chatScrollNonce` 订阅一并去掉（`AgentMessageList` 自己订阅，见 `AgentMessageList.tsx:23`）。

### C-08 · P1 · 组件层出现裸色值 `bg-black/40`，违反 design-tokens 铁律
- **模块**：`components/layout/AppShell.tsx`、`components/common/Modal.tsx`、`components/agent/AuditView.tsx`、`components/settings/SandboxPermissionModal.tsx`、`components/settings/ToolsZone.tsx`
- **证据**：
  - `AppShell.tsx:138` `className="fixed inset-0 z-[var(--c-z-drawer)] bg-black/40 lg:hidden"`
  - `Modal.tsx:72` `className="absolute inset-0 bg-black/50 transition-opacity duration-150"`
  - `AuditView.tsx:471` `className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"`
  - `SandboxPermissionModal.tsx:276` / `ToolsZone.tsx:122` `'absolute top-0.5 h-4 w-4 rounded-full bg-white ...'`
- **问题**：`design-tokens.css:4` 明文「组件层禁止裸色值（唯一例外 #fff/#000 仅允许出现在本文件 Token 定义处）」。这 5 处全部违规，且**闸门查不出来**（见 G-01）。附带问题：`AuditView.tsx:471` 用 `z-50` 而非 `z-[var(--c-z-modal)]`，层级脱离 Token 体系，与 `Modal` 的 `--c-z-modal: 400` 冲突。
- **修法**：新增 `--c-overlay-scrim: rgba(0,0,0,0.5)`（深色）/ `rgba(0,0,0,0.35)`（浅色）与 `--c-switch-thumb`，组件改用 `bg-[var(--c-overlay-scrim)]`；`z-50` → `z-[var(--c-z-modal)]`。

### C-09 · P2 · 平板抽屉的 `md:flex` 是无效类，且断点语义与注释不符
- **模块**：`components/layout/AppShell.tsx`
- **证据**：`:134` 注释「平板抽屉（768-1023）」；`:142` `className="fixed inset-y-0 left-0 z-[var(--c-z-drawer)] flex w-72 ... md:flex lg:hidden"`
- **问题**：基础类已含 `flex`，`md:flex` 完全冗余；且 `<768` 时抽屉同样会渲染（只有 `lg:hidden` 上限），与注释声明的「768-1023」不符——手机端已有 `MobileTabBar` 的「会话」Tab（`:125-132`），抽屉是重复入口。
- **修法**：改为 `hidden md:flex lg:hidden`，让断点语义与注释一致；或删注释、明确「手机端也可用抽屉」。

### C-10 · P2 · 抽屉遮罩是可点击 `div`，无 role / 无键盘可达
- **模块**：`components/layout/AppShell.tsx`
- **证据**：`:137-141`
  ```tsx
  <div className="fixed inset-0 z-[var(--c-z-drawer)] bg-black/40 lg:hidden"
       onClick={() => setSidebarOpen(false)} />
  ```
- **问题**：`onClick` 挂在无 `role`、无 `tabIndex`、无 `aria-label` 的 `div` 上。键盘用户只能靠 `:43` 的 Esc 关闭（这条是好的），但读屏用户完全不知道存在一个可关闭的遮罩层。
- **修法**：`aria-hidden="true"` + 保留 Esc 作为唯一键盘路径（推荐，遮罩本不该可聚焦）；或改 `<button type="button" aria-label="关闭会话抽屉">`。

### C-11 · P2 · 中转配置引导里 `localStorage.setItem` 无保护，配额满时半途而废
- **模块**：`components/layout/AppShell.tsx`
- **证据**：`:75-85`
  ```tsx
  store.update({ provider: 'custom', customBaseUrl: cfg.baseUrl, model: cfg.model, ... });
  localStorage.setItem(RELAY_BOOTSTRAP_KEY, String(Date.now()));   // :81 无 try
  useUiStore.getState().pushToast({ ... });                          // :82 到不了
  ```
- **问题**：`:62` 的读有 `try/catch`，`:72`/`:81` 的写没有。Safari 无痕 / 配额满时 `setItem` 抛 `QuotaExceededError`，被 `:87` 的 `.catch(() => {})` 静默吞掉：配置**已生效**但「已载入本地中转配置」的 toast 不出现，且 `RELAY_BOOTSTRAP_KEY` 未落盘 → 下次启动重复套用。
- **修法**：把 `setItem` 包进 `try {} catch {}`，或抽 `lib/storage.ts` 的 `safeSetItem(key, value): boolean` 统一处理（与 `saveSettings` 的降级语义对齐）。

### C-12 · P2 · `Modal` 焦点圈禁有逃逸口：焦点在面板外时 Tab 直接跑掉
- **模块**：`components/common/Modal.tsx`
- **证据**：`:33-44`
  ```tsx
  if (e.key !== 'Tab' || !panelRef.current) return;
  const nodes = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
  if (nodes.length === 0) return;
  const first = nodes[0]; const last = nodes[nodes.length - 1];
  if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  ```
- **问题**：只有 `activeElement` **恰好等于**首/末元素时才拦截。若焦点落在 `document.body`（用户点了遮罩 `:71-75`、或面板内首个元素被卸载），两个分支都不命中，Tab 会把焦点送到**弹层背后的页面**——`aria-modal="true"` 与实际行为不符。
- **修法**：改为「不在面板内就拉回」：
  ```tsx
  const active = document.activeElement as HTMLElement | null;
  if (!active || !panelRef.current.contains(active)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); return; }
  ```

### C-13 · P2 · `Modal` 用 `aria-label={title}` 而非关联可见标题
- **模块**：`components/common/Modal.tsx`
- **证据**：`:78-80` `role="dialog" aria-modal="true" aria-label={title}`
- **问题**：`title` 是 props 字符串，与面板内实际渲染的标题节点无关联；标题若被截断/加图标/多语言替换，读屏读到的与视觉不一致。项目里 `AuditView.tsx:476` 已用 `aria-labelledby="undo-dialog-title"` 的正确写法，两套并存。
- **修法**：面板内标题加 `id`，弹层改 `aria-labelledby`；`aria-label` 仅作无标题时的兜底。

### C-14 · P2 · `Modal` 未隔离背景，读屏仍可遍历弹层外内容
- **模块**：`components/common/Modal.tsx`
- **证据**：`:70` 外层 `div` 无 `inert`，`:67` `if (!open) return null;` 之外无任何背景处理
- **问题**：`aria-modal="true"` 只是「声明」，不阻止 AT 遍历 DOM 兄弟节点。WAI-ARIA 要求配合 `inert` 或 `aria-hidden` 使用。
- **修法**：`AppShell` 根节点在任一弹层打开时加 `inert`（React 19 原生支持 `inert` 属性）。

### C-15 · P1 · 审批「改参数」只校验是 JSON 对象，不校验工具参数契约
- **模块**：`components/agent/ToolApprovalBar.tsx`
- **证据**：`:123-138`
  ```tsx
  parsed = JSON.parse(draftArgs);
  ...
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    setDraftError('参数必须是 JSON 对象'); return;
  }
  void submit('revise', parsed as Record<string, unknown>);
  ```
- **问题**：这是**人类最后一道闸门**，却只做「是不是对象」的形状检查。用户（或被诱导的用户）可以把 `path` 从 `data/a.txt` 改成 `../../.env`、把 `url` 改成内网地址，前端一律放行，风险完全推给服务端。审批 UI 的语义是「我确认这份参数」，而它并不告诉用户参数**变成了什么**。
- **修法**：① 用工具 schema 做一次前端校验（`services/api-tools.ts` 已有工具清单，含参数定义）；② 提交前强制展示 `ToolCallDiff`（组件已存在，`:2493` 字节）的 before/after 差异；③ 高风险工具（`risk === 'high'`）禁止 `revise`，只允许 approve/reject。

### C-16 · P2 · 审批失败分支用无守卫的 `as` 断言取错误码
- **模块**：`components/agent/ToolApprovalBar.tsx`
- **证据**：`:114-117`
  ```tsx
  } catch (err) {
    const status = (err as { status?: number }).status ?? 0;
    const code = (err as { code?: string }).code;
  ```
- **问题**：`catch` 的 `err` 是 `unknown`，可能是 `string`/`null`。`(null as {status?}).status` 直接抛 `TypeError`，把「审批失败」变成「审批组件崩溃」。项目已有 `lib/error-kind.ts`（6007 字节）做归一化，这里绕过了它。
- **修法**：`const e = toApiError(err);` 用 `lib/error-kind.ts` 的归一化函数，或 `err instanceof ApiError` 判定。

### C-17 · P2 · 消息流容器缺 `role="log"` / `aria-live`，流式输出对读屏不可感知
- **模块**：`components/agent/AgentMessageList.tsx`
- **证据**：`:59-73` 根节点只有 `ref` + `className`，无任何 ARIA 角色；对比 `RunInspector.tsx:29` 已正确使用 `aria-live="polite" aria-label="阶段序列"`
- **问题**：`AgentInput.tsx:80` 把 `aria-live="polite"` 挂在**建议按钮**上（交互元素挂 live region 是反模式），而真正需要播报的消息流没有。读屏用户发完任务后听不到任何增量。
- **修法**：消息流根节点 `role="log" aria-live="polite" aria-relevant="additions text"`；`AgentInput` 的 `aria-live` 移到包裹提示的容器上。

### C-18 · P2 · 两处列表用数组下标当 key
- **模块**：`components/agent/ToolCallDiff.tsx`、`components/settings/ModelCapabilityPanel.tsx`
- **证据**：`ToolCallDiff.tsx:34` `key={index}`；`ModelCapabilityPanel.tsx:254` `<div key={i} className="h-5 w-16 animate-pulse rounded bg-bg-secondary" />`
- **问题**：`ToolCallDiff` 的 diff 行会随参数编辑**增删**，下标 key 会让 React 复用错行 → 编辑时高亮/滚动位置错位。骨架屏是静态数组，风险低但同属反模式。
- **修法**：diff 行 key 用 `${type}-${lineNo}-${content.slice(0,16)}`；骨架屏用 `Array.from({length:n},(_,i)=>i)` 并显式 `key={\`sk-\${i}\`}` 或直接 `key={i}` 加注释说明静态。

### C-19 · P2 · `AgentInput` 每次按键都对全量消息重算推荐
- **模块**：`components/agent/AgentInput.tsx`
- **证据**：`:27` `const suggestion = useMemo(() => (value.trim() ? '' : suggestNextStep(messages)), [messages, value]);`
- **问题**：依赖里有 `value`，于是**每敲一个字符**都重跑 `suggestNextStep(messages)`（扫描整个消息数组）。长会话（数百条）下每次按键都做一次 O(n) 遍历，且结果在 `value` 非空时恒为 `''`——纯浪费。
- **修法**：拆成两个 memo：`const hasInput = value.trim().length > 0;` + `const suggestion = useMemo(() => suggestNextStep(messages), [messages]);`，渲染时 `hasInput ? '' : suggestion`。

---

## 阶段 ② 状态层（stores/）

### S-01 · P0 · `device-store` 的 `loadMapping` 无类型守卫，localStorage 被污染即白屏
- **模块**：`lib/device-store.ts`（被 `stores/serverSessionStore.ts` 在**模块初始化期**调用）
- **证据**：
  - `device-store.ts:9-15`
    ```ts
    function loadMapping(): Record<string, string> {
      try {
        const raw = localStorage.getItem(SESSION_TOKENS_KEY);
        if (raw) return JSON.parse(raw);      // ← 无任何形状校验
      } catch { /* 忽略解析错误 */ }
    ```
  - `device-store.ts:38-43` `const mapping = loadMapping(); if (sessionId && mapping[sessionId]) ... return mapping['_legacy'] ?? null;`
  - `serverSessionStore.ts:63-65`
    ```ts
    activeSessionId: loadActiveSessionId(),
    deviceToken: loadDeviceToken(loadActiveSessionId()),   // ← 在 create() 初始化器里同步执行
    ```
- **问题**：`JSON.parse` 的 `try/catch` 只包住**解析**，不包住**使用**。只要 `codelens.sessionTokens.v1` 的值是合法 JSON 但不是对象——`"null"`、`"[]"`、`"\"abc\""`、`"123"`——`loadMapping()` 就返回非对象：
  - `mapping[sessionId]` 在 `null` 上 → `TypeError: Cannot read properties of null`
  - 该异常发生在 `create()` 的初始化器里，**不在任何 try 内**，React 根渲染直接抛错 → **整页白屏**，且用户无法通过 UI 自愈（清 localStorage 才能恢复）。
  - 同一根因还波及 `saveDeviceToken`（`mapping[sessionId] = token` 对原始值赋值在严格模式下抛 `TypeError`）、`deleteDeviceTokenForSession`（`id in mapping` 对 `null` 抛错）、`loadAllDeviceTokens`（`Object.values(null)` 抛错）。
- **为什么闸门拦不住**：`tsc --noEmit` 看不到（`JSON.parse` 返回 `any`）；vitest 现有用例不构造「合法 JSON 但非对象」的夹具（见 G-02）。
- **修法**：`loadMapping` 返回前做形状收敛：
  ```ts
  function isTokenMap(v: unknown): v is Record<string, string> {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
    return Object.values(v).every((x) => typeof x === 'string');
  }
  function loadMapping(): Record<string, string> {
    try {
      const raw = localStorage.getItem(SESSION_TOKENS_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (isTokenMap(parsed)) return parsed;
        // 形状不对：丢弃脏数据，走迁移/空表，绝不让它进入调用方
        localStorage.removeItem(SESSION_TOKENS_KEY);
      }
    } catch { /* 解析失败同样走迁移 */ }
    ...
  }
  ```

### S-02 · P1 · `bumpMismatch` 用闭包外的 `prev` 写回，熔断计数会丢更新
- **模块**：`stores/approvalStore.ts`
- **证据**：`:77-85`
  ```ts
  bumpMismatch: (callId) => {
    const prev = get().byCallId[callId];        // ← 在 set 之外读
    if (!prev) return 0;
    const next = prev.mismatchCount + 1;
    set((state) => ({
      byCallId: { ...state.byCallId, [callId]: { ...prev, mismatchCount: next } },  // ← 用旧 prev 覆盖
    }));
    return next;
  },
  ```
- **问题**：`set` 的 updater 拿到了最新的 `state`，却用**闭包里的旧 `prev`** 展开。同一 tick 内连续两次 `bumpMismatch`（例如用户快速双击「拒绝」、或两个标签页同时提交）都读到 `mismatchCount = 0`，写回 `1` 和 `1` —— 计数从 0 只涨到 1。`MISMATCH_ABORT_THRESHOLD`（`lib/approval-receipt.ts`）是**审批熔断器**，丢更新等于熔断被推迟，安全边界被削弱。
- **修法**：把读也放进 updater：
  ```ts
  bumpMismatch: (callId) => {
    let next = 0;
    set((state) => {
      const prev = state.byCallId[callId];
      if (!prev) return state;
      next = (prev.mismatchCount ?? 0) + 1;
      return { byCallId: { ...state.byCallId, [callId]: { ...prev, mismatchCount: next } } };
    });
    return next;
  },
  ```

### S-03 · P1 · `markRetrySuccess` 只改 status 不清 error，卡片同时显示「成功」和错误原文
- **模块**：`stores/toolCallStore.ts`
- **证据**：`:295-300`
  ```ts
  markRetrySuccess: (callId) =>
    set((state) => {
      const prev = state.byId[callId];
      if (!prev) return state;
      return { byId: { ...state.byId, [callId]: { ...prev, status: 'success' } } };
    }),
  ```
  对比 `applyResult:195` 明确写了 `...(payload.error ? { error: payload.error } : succeeded ? { error: undefined } : {})` —— 说明作者知道「成功要清旧错」，但 `markRetrySuccess` 漏了。
- **问题**：重试成功后 `status === 'success'` 而 `error` 仍在，`ToolCallCard` 会渲染绿色成功徽标 + 红色错误块；`countUnsuccessful`（`:318`）按 status 统计为 0，与视觉矛盾。
- **修法**：`{ ...prev, status: 'success', error: undefined, retrySucceededAfter: prev.retryCount }`。

### S-04 · P1 · 工具事件对未知 `callId` 一律静默丢弃，无任何可观测痕迹
- **模块**：`stores/toolCallStore.ts`
- **证据**：`setProgress:160`、`applyResult:177`、`attachApproval:204`、`applyDedup:224`、`markReviewPending:244`、`setReview:251`、`markRetry:279`、`markRetrySuccess:298` —— 8 处统一 `if (!prev) return state;`
- **问题**：`tool_result` 先于 `tool_call` 到达（SSE 乱序、`reset()` 与新流竞争、`hydrate` 整体替换窗口内）时，结果被**无声吞掉**：卡片永远停在 `pending`，用户看到「工具卡住了」，而控制台、store、UI 三处都没有任何证据说明「有一条 result 被丢了」。这正是「证据链没做进架构」的典型——**丢弃是合法的降级，但丢弃必须留痕**。
- **修法**：加一个 `droppedEvents: Array<{ kind: string; callId: string; at: number }>`（上限 50 环形），并在 `ToolCallCard` 的调试区/`RunInspector` 暴露计数；同时 `applyResult` 对未知 callId 走「补建占位 VM」而不是丢弃（结果本身已含 `name`，足以渲染一张卡）。

### S-05 · P1 · `runStore.applyStage` 不校验 `runId`，上一轮的迟到 stage 会污染新一轮
- **模块**：`stores/runStore.ts`
- **证据**：`:88-92`
  ```ts
  applyStage: (stage) =>
    set((state) => {
      const nextHistory = [...state.stageHistory, stage].slice(-30);
      return { stage, runId: stage.runId ?? state.runId, stageHistory: nextHistory };
    }),
  ```
- **问题**：`useAgentStream` 的 `accept()` 门控（`useAgentStream.ts:130`）只拦「已 settle 或非当前 controller」的帧。但 `beginRun()`（`:74-86`）会把 `runId` 清成 `null`，而**旧流的 stage 帧若在 `beginRun` 之后、新流首个 stage 之前到达**，`isCurrent()` 已为真（新 controller 已登记），于是旧 stage 被写进新轮的 `stageHistory`，并把 `runId` 设成旧值 → 审计台 `AuditView runId={runId}`（`AgentWorkbench.tsx:232`）取到**上一轮**的审计数据。
- **修法**：`applyStage` 增加单调守卫：`if (state.runId && stage.runId && stage.runId !== state.runId) return state;`；`beginRun` 同时记录 `runEpoch`，stage 携带 epoch 校验。

### S-06 · P2 · `runStore` 的初始态与 `reset()` 是两份手抄常量，字段漂移无闸门
- **模块**：`stores/runStore.ts`
- **证据**：初始态 `:62-72`（11 个字段）与 `reset()` `:123-135`（11 个字段）逐字重复
- **问题**：新增字段只改一处就会留下「reset 后仍残留上一轮值」的隐蔽 bug；`tsc` 不会报（`set()` 接受 `Partial`）。
- **修法**：抽 `const INITIAL_RUN_STATE = { streaming:false, meta:null, ... } as const;`，`create` 与 `reset` 都展开它。

### S-07 · P2 · `runStore.applyDone` / `failRun` 不清 `acceptedAt`，等待计时器可能继续跑
- **模块**：`stores/runStore.ts`
- **证据**：`:111-112` `applyDone: (done, elapsedMs) => set({ streaming: false, run: { ...done, elapsedMs } })`；`:120` `failRun: (error) => set({ streaming: false, error })`
- **问题**：`acceptedAt`（`:38` 注释「用于已等待 N 秒本地计时」）只在 `beginRun`/`reset` 里变。任何以 `acceptedAt` 为基准的计时组件在 `done`/`failRun` 之后仍会继续累加，直到 `reset()` 被调用——而 `reset()` 只在 `abort` 分支（`useAgentStream.ts:176,187`）和 `clearError` 里调用，**正常 done 路径不 reset**。
- **修法**：`applyDone`/`failRun` 一并 `acceptedAt: null`。

### S-08 · P2 · `uiStore.pushToast` 的定时器不可取消，且 toast 队列无上限
- **模块**：`stores/uiStore.ts`
- **证据**：`:100-107`
  ```ts
  pushToast: ({ message, variant = 'info' }) => {
    const id = createId('toast');
    set({ toasts: [...get().toasts, { id, message, variant }] });
    if (typeof window !== 'undefined') {
      window.setTimeout(() => get().dismissToast(id), TOAST_DURATION);
    }
  },
  ```
- **问题**：① 定时器句柄不保存，`dismissToast` 手动关闭后定时器仍会跑一次（无害但泄漏）；② 无 `MAX_TOASTS` 上限，一次失败重试风暴（如 `refreshProviders` 连续失败）会堆出几十条 toast 并各自占一个 2s 定时器；③ `get().toasts` 在 `set` 外读，与 S-02 同类竞态（连续两次 `pushToast` 同 tick 会丢一条）。
- **修法**：`set((s) => ({ toasts: [...s.toasts, t].slice(-MAX_TOASTS) }))`；定时器存 `Map<id, timer>`，`dismissToast` 里 `clearTimeout`。

### S-09 · P2 · `settingsStore.update` 不校验 patch，`customBaseUrl` 可写入任意 scheme
- **模块**：`stores/settingsStore.ts` + `lib/storage.ts`
- **证据**：`settingsStore.ts:115-123`
  ```ts
  update: (patch) => {
    const next = { ...get().settings, ...patch };   // ← 无任何字段校验
    if (patch.theme) applyResolvedTheme(patch.theme);
    set({ settings: next });
    if (!saveSettings(next)) { ... }
  },
  ```
  `storage.ts:32-34` 只判「是非空字符串」：
  ```ts
  if (typeof raw.customBaseUrl === 'string' && raw.customBaseUrl) {
    out.customBaseUrl = raw.customBaseUrl;
  }
  ```
- **问题**：`storage.ts:12` 的注释明确写「默认不给任何公网地址：自定义端点必须由用户在设置里显式填写（避免明文 HTTP 打公网 IP）」，但**没有任何代码阻止 `http://`**。用户（或被诱导粘贴的配置）填 `http://1.2.3.4/v1` 后，API Key 会以明文 HTTP 发出；`AppShell.tsx:77` 的自动引导更是把 `cfg.baseUrl` 直接写进设置，来源是本地中间件响应，未经校验。
- **修法**：在 `sanitizeSettings` 与 `update` 共用同一个 `normalizeBaseUrl(raw): string | null`：只接受 `https:`，或 `http:` 且 host 为 `localhost`/`127.0.0.1`/`[::1]`；不合法则回落 `''` 并 `pushToast` 提示。

### S-10 · P2 · `serverSessionStore.loadList` 对每个令牌串行查询，N 个会话 N 次往返
- **模块**：`stores/serverSessionStore.ts`
- **证据**：`:79-83`
  ```ts
  const merged = new Map<string, ServerSession>();
  for (const t of loadAllDeviceTokens()) {
    const data = await listSessions(t);      // ← 串行 await
    for (const s of data.items) merged.set(s.id, s);
  }
  ```
- **问题**：`loadAllDeviceTokens()` 返回「_legacy + 每会话映射」去重后的集合。方案 A 时期创建的会话越多，令牌越多，`loadList` 的往返次数线性增长且**串行**——侧栏刷新肉眼可见地变慢。`handleStop`（`AgentWorkbench.tsx:226`）每次中止都调一次 `loadList`，放大效应明显。
- **修法**：`await Promise.all(tokens.map((t) => listSessions(t).catch(() => ({ items: [] }))))` 并发化；单令牌失败不应让整次刷新失败（当前 `for` 里任一 `await` 抛错会跳到 `:97` 的 catch，把已合并的部分全部丢弃）。

### S-11 · P2 · `serverSessionStore.renameOnServer` 吞掉所有错误，失败无任何反馈
- **模块**：`stores/serverSessionStore.ts`
- **证据**：`:193-203`
  ```ts
  } catch {
    if (prev) set({ sessions: get().sessions.map((s) => (s.id === id ? prev : s)) });
  }
  ```
- **问题**：`catch {}` 无参数、无日志、无 toast。重命名失败时标题**静默弹回旧值**，用户会以为是自己没点中。与 `loadList`/`selectSession` 都写 `lastError` 的做法不一致。
- **修法**：`catch (err) { ...; set({ lastError: ... }); pushToast({ message: '重命名失败，已还原', variant: 'error' }); }`。

### S-12 · P2 · `useTheme` 与 `useResolvedTheme` 各自注册一份 `matchMedia` 监听
- **模块**：`hooks/useTheme.ts`
- **证据**：`:12-15` 与 `:27-29` 两处 `mq.addEventListener('change', ...)`
- **问题**：同一份系统偏好被监听两次；且 `settingsStore.update`（`:117`）**也**会调 `applyResolvedTheme`，于是 `data-theme` 有 3 个写入点（`update` / `useTheme` / `useResolvedTheme` 的 `update` 只改 state 不改 DOM）。写入点分散意味着「谁最后写谁生效」，主题闪变难以定位。
- **修法**：收敛为单一 `applyTheme` 出口：`useTheme` 只负责订阅系统偏好并调用 `settingsStore.setTheme`，DOM 写入只在 `applyResolvedTheme` 一处；`useResolvedTheme` 复用 `useTheme` 的结果而非再订阅。

---

## 阶段 ③ 服务层（services/api-http.ts、services/stream.ts、services/api-rsi.ts、lib/relay.ts）

### V-01 · P1 · `parseAgentSSE` 无 `try/finally`，handler 抛错即泄漏 reader 锁与连接
- **模块**：`services/stream.ts`
- **证据**：`:144-235`
  ```ts
  const reader = body.getReader();
  ...
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n');
    let idx = buffer.indexOf('\n\n');
    while (idx !== -1) {
      dispatch(buffer.slice(0, idx));      // ← dispatch 里调 handlers.onXxx?.()，可能抛
      ...
    }
  }
  ```
- **问题**：`dispatch` 会同步调用 `handlers.onDelta` / `onToolCall` 等业务回调。任一回调抛错（例如 `onDelta` 里 `segments` 结构异常、`onRunReport` 里字段缺失）都会让异常穿透 `parseAgentSSE`，**跳过 `reader.cancel()`**：`ReadableStream` 的锁不释放、底层 HTTP 连接不关闭。`useAgentStream` 的 `catch` 会兜住异常并 `settle('error')`，但连接泄漏已经发生；连续几次后浏览器对同源并发连接数（HTTP/1.1 下 6 条）被占满，后续所有请求排队。
- **修法**：
  ```ts
  try {
    while (true) { ... }
    const tail = buffer.trim();
    if (tail) dispatch(tail);
  } finally {
    try { await reader.cancel(); } catch { /* 已关闭 */ }
    reader.releaseLock();
  }
  ```
  同时把 `dispatch` 内的 handler 调用包一层 `try { handler(data) } catch (e) { handlers.onWarning?.({ text: ... }) }`，让「单帧处理失败」降级为警告而不是中断整条流。

### V-02 · P1 · SSE 流无超时/无空闲检测，上游挂起则 UI 永久停在「生成中」
- **模块**：`services/stream.ts` + `hooks/useAgentStream.ts`
- **证据**：`stream.ts:29-40` `openAgentStream` 只透传调用方的 `signal`，无 `AbortSignal.timeout`；`useAgentStream.ts:110` `const controller = new AbortController();` 也无定时器
- **问题**：`api-http.ts:96` 给普通请求设了 `REQUEST_TIMEOUT_MS = 60_000`，但**流式通道完全豁免**。若上游在 `upstream_first_byte` 之后卡住（TCP 活着、不再吐字节），`reader.read()` 永不 resolve，`streaming` 永远为 `true`：发送按钮禁用、`RunStageBanner` 的「已等待 N 秒」无限增长，用户只能手动点中止。这是「超时」这一层保护在架构上的**缺口**，不是某一行写错。
- **修法**：在 `useAgentStream.start()` 里加**空闲超时**（不是总时长）：每次收到帧就重置一个 `IDLE_TIMEOUT_MS`（建议 90s）定时器，超时则 `controller.abort()` 并 `failRun({ code: 'UPSTREAM_TIMEOUT', ... })`。总时长不设上限（长任务合法），但「多久没有任何字节」必须设上限。

### V-03 · P2 · 流结束时未 flush `TextDecoder`，末帧多字节字符可能被吞
- **模块**：`services/stream.ts`
- **证据**：`:225` `decoder.decode(value, { stream: true })` —— 循环内始终 `stream: true`；`:233-234` 结束后直接 `buffer.trim()`，**没有** `decoder.decode()` 收尾
- **问题**：`{ stream: true }` 会把不完整的多字节序列留在解码器内部。若最后一个 chunk 恰好切在一个 UTF-8 三字节字符（中文）中间，该字符永远不会被输出，末帧 JSON 因此不完整 → `parseEventData` 返回 `null` → **最后一帧被静默丢弃**。中文场景下这不是理论问题。
- **修法**：`while` 结束后 `buffer += decoder.decode();` 再处理 tail。

### V-04 · P2 · 分帧缓冲区无上限，坏上游可撑爆内存
- **模块**：`services/stream.ts`
- **证据**：`:225-231` `buffer = (buffer + decoder.decode(...))` 只增不减，只有找到 `\n\n` 才 `slice`
- **问题**：上游若持续发送不含 `\n\n` 的字节（协议错误、或恶意构造），`buffer` 无限增长直至 OOM。`api-http.ts` 对普通响应有 `res.text()` 的自然边界，流式通道没有。
- **修法**：`if (buffer.length > MAX_FRAME_BYTES) { controller.abort(); throw new Error('SSE 帧超长'); }`，`MAX_FRAME_BYTES` 取 1 MiB。

### V-05 · P2 · 未知事件名与坏 JSON 帧被静默丢弃，无计数无告警
- **模块**：`services/stream.ts`
- **证据**：`:161` `if (!EVENT_NAMES.includes(eventName as AgentSSEEventType)) return;`；`:163` `if (data === null) return;`；`:104-118` `parseEventData` 的 `catch { return null; }`
- **问题**：服务端新增事件（如 `heartbeat`）或某帧 JSON 被截断时，前端**完全无感**：不计数、不告警、不进 `warningStore`。排查「为什么某张卡不出现」时没有任何证据链。项目已有 `stores/warningStore.ts`（1740 字节）与 `onWarning` 通道，却没用在这里。
- **修法**：`parseAgentSSE` 维护 `stats = { frames, dispatched, unknownEvent, badJson }`，结束时若 `unknownEvent + badJson > 0` 就 `handlers.onWarning?.({ text: \`SSE 丢弃 ${n} 帧（未知事件 ${a} / 坏 JSON ${b}）\` })`。

### V-06 · P2 · 巨型 `switch` + `as PayloadOf<...>` 断言，载荷形状零校验
- **模块**：`services/stream.ts`
- **证据**：`:70-102` 16 层嵌套条件类型 `PayloadOf<T>`；`:165-217` 17 个 `case` 全部 `handlers.onX?.(data as PayloadOf<'x'>)`
- **问题**：`data` 是 `unknown`，`as` 是**纯编译期断言**，运行时不做任何检查。`PayloadOf` 那 33 行条件类型链在 `switch` 里被 `key` 收窄后**完全没起作用**（每个 case 都手写了字面量），是纯装饰。服务端字段改名（`callId` → `call_id`）时，`onToolCall` 收到 `{call_id}`，`upsertToolCall` 里 `payload.callId` 为 `undefined` → 卡片 key 变成 `"undefined"`，多张卡互相覆盖。
- **修法**：删掉 `PayloadOf` 条件类型链（省 33 行），改为每个事件一个轻量守卫 `isToolCallPayload(v): v is AgentToolCallPayload`（只查必需字段的类型），守卫不过则计入 V-05 的 `badJson` 统计。

### V-07 · P1 · `abortAgentRun` 无超时且吞掉一切错误，跨标签页中止可能静默失效
- **模块**：`services/stream.ts`
- **证据**：`:238-244`
  ```ts
  export async function abortAgentRun(sessionId: string): Promise<void> {
    await fetch('/api/v1/agent/abort', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId }),
    }).catch(() => undefined);
  }
  ```
- **问题**：① 无 `signal`、无超时——服务端不响应时这个 `await` 永久挂起（`AgentWorkbench.tsx:224` 是 `void` 调用，不阻塞 UI，但连接一直占着）；② `.catch(() => undefined)` 把 4xx/5xx **和网络错误一起吞掉**，`AgentWorkbench.tsx:220-222` 的注释说「best-effort：失败不影响本地已完成的收尾」——但「服务端没停下来」和「服务端停下来了」对用户是两件事，前者意味着 token 还在烧。注释承诺的「跨标签页时也是唯一入口」在失败时没有任何回执。
- **修法**：`signal: AbortSignal.timeout(5_000)`；失败时 `pushToast({ message: '服务端中止请求未确认，请检查运行状态', variant: 'error' })`，并返回 `boolean` 让调用方决定是否重试。

### V-08 · P2 · `readJsonBody` 对 200 + 非法 JSON 抛裸 `SyntaxError`，绕过 `ApiError` 归一化
- **模块**：`services/api-http.ts`
- **证据**：`:107-112`
  ```ts
  async function readJsonBody<T>(res: Response): Promise<T> {
    if (res.status === 204 || res.status === 205) return undefined as T;
    const text = await res.text();
    if (text.trim().length === 0) return undefined as T;
    return JSON.parse(text) as T;      // ← 抛 SyntaxError，不是 ApiError
  }
  ```
- **问题**：`:146-147` 的注释明确说「200 + 非法 JSON 仍抛 SyntaxError —— 那是服务端契约破坏，属于应当暴露的错误」。方向对，但**类型上没兑现**：所有调用方都按 `err instanceof ApiError` 分支（`serverSessionStore.ts:98,132`、`ToolApprovalBar.tsx:115`），`SyntaxError` 落进 `else` 分支后 `err.code` 为 `undefined`，UI 只能显示 `Unexpected token < in JSON` 这种对用户无意义的原文。
- **修法**：包成 `throw new ApiError('INVALID_RESPONSE', \`服务端返回了非 JSON 响应（HTTP ${res.status}）\`, res.status)`，保留 `cause` 指向原始 `SyntaxError`。

### V-09 · P2 · `parseErrorResponse` 用 `res.json()`，非 JSON 错误体直接抛错逃出归一化
- **模块**：`services/api-http.ts`
- **证据**：`:73-93`
  ```ts
  export async function parseErrorResponse(res: Response): Promise<ApiError> {
    try {
      const raw = (await res.json()) as { ... };
      ...
    } catch {
      return new ApiError(`HTTP_${res.status}`, `请求失败（HTTP ${res.status}）`, res.status);
    }
  }
  ```
- **问题**：`try` 覆盖了 `res.json()`，所以反代返回 HTML（502/504 页面）时能兜住 —— 这点是对的。但兜底把**服务端真实原因**（HTML 里的 `<title>502 Bad Gateway</title>`）完全丢弃，用户只看到「请求失败（HTTP 502）」。`relay.ts:82` 已经实现了「`text.trimStart().startsWith('<')` 判定为 SPA fallback」的同类逻辑，两处口径不一致。
- **修法**：先 `await res.text()`，再尝试 `JSON.parse`；失败时从 HTML 里提取 `<title>` 或首个非空行作为 `message` 的一部分。

### V-10 · P2 · `get`/`send` 不接受外部 `AbortSignal`，组件卸载无法取消在途请求
- **模块**：`services/api-http.ts`
- **证据**：`:114` `export async function get<T>(path: string, opts?: { timeoutMs?: number }): Promise<T>`；`:120` `export async function send<T>(path, body?, method?, deviceToken?, opts?: { timeoutMs?: number })`
- **问题**：`opts` 只有 `timeoutMs`，没有 `signal`。`AbortSignal.timeout()` 创建的信号**无法被外部提前取消**。于是 `useAsyncData` 这类 hook 在组件卸载后仍会 `setState`（React 19 不再警告，但会写入已废弃的闭包），且切会话时旧请求继续占用连接。`relay.ts:75-76` 用的是「自建 `AbortController` + `setTimeout`」的正确形态，两套并存。
- **修法**：`opts?: { timeoutMs?: number; signal?: AbortSignal }`，内部 `AbortSignal.any([opts.signal, AbortSignal.timeout(ms)].filter(Boolean))`。

### V-11 · P2 · `redactSecrets` 会把 `Date`/`Map`/`Set` 抹成空对象
- **模块**：`services/api-http.ts`
- **证据**：`:54-71`
  ```ts
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = Array.isArray(value) ? ([] as unknown as Record<string, unknown>) : {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) { ... }
    return out as T;
  }
  ```
- **问题**：`Object.entries(new Date())` 是 `[]`，`Object.entries(new Map([['a',1]]))` 也是 `[]`。任何非纯对象的对象（`Date`、`Map`、`Set`、`Error`、类实例）经过 `redactSecrets` 都会变成 `{}`。它被用在 `parseErrorResponse:81` 的**所有**错误体上，一旦服务端错误体里带 `Error` 实例序列化后的 `{name,message,stack}`（纯对象，安全）或时间戳对象，就会被静默抹平。
- **修法**：只对 `Object.getPrototypeOf(value) === Object.prototype || Array.isArray(value)` 递归，其余原样返回。

### V-12 · P2 · `api-rsi` 把任意字符串断言成联合类型，非法值静默流入 UI
- **模块**：`services/api-rsi.ts`
- **证据**：`:302-306`
  ```ts
  runId: Number(row.runId ?? row.run_id ?? 0),
  status: String(row.status ?? 'unexec') as JudgeVerdictStatus,
  ...
  measuredAt: Number(row.measuredAt ?? row.measured_at ?? 0),
  ```
- **问题**：① `as JudgeVerdictStatus` 是纯断言，服务端返回 `status: "weird"` 时前端拿到一个**不在联合类型里**的值，下游 `switch (status)` 无 `default` 分支 → 面板该行渲染空白，无任何提示；② `Number("abc")` = `NaN`，`NaN` 会一路流到 `new Date(NaN).toLocaleString()` 显示 `Invalid Date`。同文件 `:327-338` 的 `isRulesContractLike` 已经示范了正确的守卫写法，`mapEval` 没有跟上。
- **修法**：`const status = JUDGE_VERDICT_STATUSES.includes(raw as JudgeVerdictStatus) ? raw as JudgeVerdictStatus : 'unexec';`；数值用 `Number.isFinite(n) ? n : 0`。

### V-13 · P2 · `api.ts` 用 `export *` 汇总 10 个域，命名冲突只能靠 TS 兜
- **模块**：`services/api.ts`
- **证据**：`:8-17` 连续 10 条 `export * from './api-xxx'`
- **问题**：`export *` 遇到同名导出时**静默丢弃**（ES 规范：ambiguous star exports 不导出），TS 在消费端才报「不存在」。新增域时若与既有域撞名（如两个 `getStatus`），错误信息指向调用方而不是定义处，排查成本高。
- **修法**：保持 `export *`（调用方契约不变是硬要求），但加一条 CI 断言：`node -e "const m=require('./dist/api.js')"` 或 vitest 里 `expect(Object.keys(api).length).toBeGreaterThan(N)` 的**快照式**导出面测试，撞名导致导出减少时转红。

---

## 阶段 ④ 工具层（lib/cn.ts、lib/device-store.ts、lib/storage.ts、lib/format.ts、lib/error-kind.ts）

### L-01 · P0 · `device-store.loadMapping` 无类型守卫（与 S-01 同根，此处记工具层证据）
- **模块**：`lib/device-store.ts`
- **证据**：`:9-15` `if (raw) return JSON.parse(raw);` —— 返回类型标注是 `Record<string, string>`，但 `JSON.parse` 返回 `any`，**标注是谎报**。
- **问题**：见 S-01。工具层是「纯函数边界」所在，这里的边界失守直接导致状态层初始化崩溃。
- **修法**：见 S-01 的 `isTokenMap` 守卫。

### L-02 · P1 · `storage.sanitizeSettings` 接受任意 scheme 的 `customBaseUrl`
- **模块**：`lib/storage.ts`
- **证据**：`:32-34`
  ```ts
  if (typeof raw.customBaseUrl === 'string' && raw.customBaseUrl) {
    out.customBaseUrl = raw.customBaseUrl;
  }
  ```
  同文件 `:12` 的注释：「默认不给任何公网地址：自定义端点必须由用户在设置里显式填写（**避免明文 HTTP 打公网 IP**）」
- **问题**：注释声明了安全意图，代码只做了「非空字符串」检查。`http://` 端点被完整接受，API Key 会以明文发出。这是「**意图写在注释里、判据没写进代码**」的典型——注释不能当闸门。
- **修法**：新增并复用 `normalizeBaseUrl`：
  ```ts
  const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
  export function normalizeBaseUrl(raw: unknown): string {
    if (typeof raw !== 'string' || !raw.trim()) return '';
    let url: URL;
    try { url = new URL(raw.trim()); } catch { return ''; }
    if (url.protocol === 'https:') return url.toString();
    if (url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname)) return url.toString();
    return '';   // 明文 HTTP 打非本机：拒绝
  }
  ```
  `sanitizeSettings` 与 `settingsStore.update` 共用它。

### L-03 · P1 · `copyToClipboard` 降级路径在 `execCommand` 抛错时把 textarea 永久留在 DOM
- **模块**：`lib/format.ts`
- **证据**：`:49-61`
  ```ts
  const textarea = document.createElement('textarea');
  ...
  document.body.appendChild(textarea);
  textarea.select();
  const ok = document.execCommand('copy');   // ← 可能抛
  document.body.removeChild(textarea);       // ← 抛了就执行不到
  return ok;
  ```
- **问题**：`execCommand` 在部分浏览器/权限策略下会抛 `NotAllowedError`。此时 `catch` 直接 `return false`，`textarea` 留在 `document.body` 里（`position:fixed; opacity:0`）。每次复制失败泄漏一个节点；更糟的是它持有 `select()` 后的选区，可能抢走用户当前焦点。
- **修法**：`try { ... } finally { textarea.remove(); }`，把 `removeChild` 移进 `finally`。

### L-04 · P2 · `formatRelativeTime` 缺 `Number.isFinite` 守卫，NaN 时间戳渲染成 `NaN/NaN/NaN`
- **模块**：`lib/format.ts`
- **证据**：`:8-16`
  ```ts
  const diff = Math.max(0, now - timestamp);   // NaN 传播
  if (diff < MINUTE) return '刚刚';            // NaN < x 恒 false
  ...
  const d = new Date(timestamp);               // Invalid Date
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;   // NaN/NaN/NaN
  ```
- **问题**：同文件的 `formatTokens:20` 有 `if (!Number.isFinite(n) || n < 0) return '0';`，`formatRelativeTime` 没有——**同一模块内两条纯函数的边界纪律不一致**。上游 `api-rsi.ts:305` 的 `Number(row.measuredAt ?? 0)` 恰好可能产出 `NaN`（见 V-12），两条缺陷会串联。
- **修法**：`if (!Number.isFinite(timestamp)) return '—';` 置于函数首行。

### L-05 · P2 · `cn` 不合并冲突的 Tailwind 类，条件样式靠 CSS 顺序而非调用意图
- **模块**：`lib/cn.ts`
- **证据**：`:4-11` 纯字符串拼接，无 tailwind-merge
- **问题**：`cn('p-2', cond && 'p-4')` 会同时输出 `p-2 p-4`，最终生效的是**样式表里后定义的那个**，与调用方「后者覆盖前者」的直觉相反。项目里大量条件类（如 `AppShell.tsx:109` `cn('flex min-w-0 flex-1 flex-col', mobileTab !== 'chat' && 'max-md:hidden')`）依赖这个行为，目前恰好没冲突，但这是**隐式契约**：任何一次「同属性条件覆盖」都会静默失效。
- **修法**：不引入依赖的前提下，至少在 `cn` 的 JSDoc 里写明「不做冲突合并，同属性类请用互斥三元而非追加」；并加一条 vitest 断言 `cn('p-2','p-4') === 'p-2 p-4'` 把该契约钉住（防止有人误以为它做了 merge）。

### L-06 · P2 · `error-kind.ts` 是正面样板：kind 为主索引 + 兜底分支，应被其余模块对齐
- **模块**：`lib/error-kind.ts`
- **证据**：`:1-2` 注释「主索引用 error.kind（不是 error.code）… 未知 kind 走兜底分支，绝不崩」；`:33` `const TABLE: Record<ToolErrorKind, ErrorKindConfig>`（穷尽性由类型保证）
- **问题**：这是全仓**唯一**把「未知输入必须有兜底」做成类型约束的地方。反观 `api-rsi.ts:303`（`as JudgeVerdictStatus`）、`stream.ts:167`（`as PayloadOf<'stage'>`）、`ToolApprovalBar.tsx:115`（`as {status?: number}`）——三处都在用断言绕过同一类问题。
- **修法**：把 `error-kind.ts` 的模式提炼为 `lib/assert-shape.ts`（`isOneOf<T>(list, v)` / `isRecord(v)` / `finiteNumber(v, fallback)`），供上述三处复用。

---

## 阶段 ⑤ 样式层（styles/design-tokens.css、styles/app.css）

### T-01 · P1 · 浅色主题下 `--c-shimmer` 是白色渐变，`.shimmer-sweep` 悬停光扫完全不可见
- **模块**：`styles/design-tokens.css`
- **证据**：`:128`（浅色块内）
  ```css
  --c-shimmer: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.10), transparent);
  ```
  对比深色块 `:70` `--c-shimmer: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.08), transparent);`
  消费方 `app.css:119-127` `.shimmer-sweep::after { background-image: var(--c-shimmer); }`
- **问题**：浅色主题背景是 `#FAFAFA`/`#FFFFFF`，白色 10% 的渐变叠上去**零对比**。深色块直接复制过来时没换色相——这是「双主题 Token 成对定义」这条纪律的漏网：变量**存在**（所以 `check-ui-static` 的哈希基线通过），但**语义错了**。
- **修法**：浅色用暗色光扫 `rgba(0, 0, 0, 0.06)`；并加一条断言：`--c-shimmer` / `--c-edge-light` / `--c-glass-bg` 三个「效果层」变量在 light 块内不得出现 `rgba(255, 255, 255` 字面量（见 G-05）。

### T-02 · P2 · 浅色主题 `--c-bg-secondary` 与 `--c-bg-inset` 同为 `#FFFFFF`，inset 层级消失
- **模块**：`styles/design-tokens.css`
- **证据**：`:83` `--c-bg-secondary: #FFFFFF;` 与 `:85` `--c-bg-inset: #FFFFFF;`
- **问题**：深色块里 `--c-bg-secondary: #0A0A0A` / `--c-bg-inset: #030303` 是**明确的两级**（`:18`/`:20`），浅色块把两级压成一级。消费方 `ToolApprovalBar.tsx:149` `bg-bg-inset`、`AuditView.tsx:591` `bg-bg-inset` 在浅色下与父容器同色，卡片边界只剩 `border` 一条线。
- **修法**：浅色 `--c-bg-inset: #F4F4F5`（比 secondary 略深），保持「inset 比 surface 更内凹」的语义方向。

### T-03 · P2 · CodeMirror 语法高亮覆写里 14 条规则漏 `!important`，与同文件其余 20 条不一致
- **模块**：`styles/app.css`
- **证据**：`:32-34` 注释「CM6 的 style module 为运行时注入，与静态样式表竞争；用更高特异性选择器确保 Token 色板胜出」。
  - 带 `!important`：`:35-48`、`:53`、`:56-57`
  - **不带** `!important`：`:49` `.tok-variableName-2`、`:50` `.tok-unit`、`:51` `.tok-literal`、`:52` `.tok-labelName`、`:54` `.tok-definition`、`:55` `.tok-heading`、`:58` `.tok-regexp`、`:59` `.tok-escape`、`:60` `.tok-special`、`:61` `.tok-operator`、`:62` `.tok-punctuation`、`:63` `.tok-typeOperator`、`:64` `.tok-invalid`、`:65` `.tok-link`
- **问题**：注释声明的机制（`!important` 压过 CM6 注入样式）只对一半规则生效。这 14 个 token 在主题切换时可能保持 CM6 默认色（深色主题下尤其明显：`tok-operator` 会显示成 CM6 的默认灰而非 `--c-text-secondary`）。**同一份文件里两套写法**，读者无法判断哪个是规范。
- **修法**：统一补 `!important`；或更彻底——把这段改成 `:where()` 降权 + 单条 `!important` 的写法，减少 34 行重复。

### T-04 · P2 · `app.css` 引用 Tailwind 默认字号变量，与「只引用 design-tokens」的自述规则冲突
- **模块**：`styles/app.css`
- **证据**：`:3` 文件头「铁律：只允许引用 design-tokens.css 定义的 Token 变量，禁止裸色值」；`:14` `font-size: var(--text-lg)`、`:15` `var(--text-base)`、`:24` `var(--text-sm)`
- **问题**：`--text-lg` / `--text-base` / `--text-sm` 是 **Tailwind v4 默认主题**变量（由 `design-tokens.css:9` 的 `@import "tailwindcss"` 引入），不是本仓 `--c-*` / `--space-*` Token。规则说「只引用 design-tokens」，实际引用了 Tailwind 默认值——**规则与实现漂移**，且 Tailwind 升版改默认字号时这里会静默变化。
- **修法**：要么在 `design-tokens.css` 里显式定义 `--c-font-size-lg/base/sm` 并改用之，要么把文件头规则改成「只允许引用 design-tokens 的 `--c-*` 与 Tailwind 主题变量」。

### T-05 · P2 · 响应式断点全部散落在组件类名里，无集中定义、无一致性断言
- **模块**：`styles/*` + `components/layout/*`
- **证据**：`code_search` 全仓 `@media` 仅 4 处，**全是 `prefers-reduced-motion`**，无一处宽度断点；宽度断点全部以 Tailwind 前缀出现在组件里：`AppShell.tsx:104` `lg:flex`、`:117` `md:w-[300px] xl:w-[320px]`、`:127` `md:hidden`、`:138` `lg:hidden`、`:142` `md:flex lg:hidden`、`MobileTabBar.tsx:24` `md:hidden`、`SideRail.tsx:43` `lg:flex`、`StatusBar.tsx:37` `max-md:hidden`
- **问题**：`AppShell.tsx:2-3` 的注释声明了三档布局（`≥1024` / `768-1023` / `<768`），但实现里混用了 `md:`（768）、`lg:`（1024）、`xl:`（1280）与 `max-md:` 四种前缀，且 `xl:w-[320px]` 引入了注释里没有的第四档。**布局契约只存在于注释**，没有任何断言能发现「某组件用了注释未声明的断点」。
- **修法**：在 `design-tokens.css` 里用 `@theme` 显式声明三档断点（`--breakpoint-md: 768px; --breakpoint-lg: 1024px;`），并加静态断言：`components/` 下不得出现 `xl:` / `2xl:` 前缀（除非在豁免清单）。

---

## 阶段 ⑥ 闸门审计 —— 「证据链与闸门是否做进架构」

> 这一节回答本轮的核心问题：**上面 40+ 条发现，系统有没有能力自己发现并拦住？**
> 结论：**大部分不能**。闸门存在，但闸门的判据有盲区，且盲区不被自测覆盖。

### G-01 · P0 · `check-ui-static` 的颜色判据漏掉 Tailwind 命名色，5 处违规在 CI 全绿下长期存在
- **模块**：`client/scripts/check-ui-static.mjs`
- **证据**：`:32`
  ```js
  const COLOR_RE = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
  ```
  该正则只匹配 `#hex`、`rgb()/rgba()`、`hsl()/hsla()`。**不匹配** `bg-black/40`、`bg-white`、`text-white`、`border-white`。
  实测漏网（`code_search` 全仓命中 5 处）：
  - `components/layout/AppShell.tsx:138` `bg-black/40`
  - `components/common/Modal.tsx:72` `bg-black/50`
  - `components/agent/AuditView.tsx:471` `bg-black/40`
  - `components/settings/SandboxPermissionModal.tsx:276` `bg-white`
  - `components/settings/ToolsZone.tsx:122` `bg-white`
- **问题**：`design-tokens.css:4` 的铁律「组件层禁止裸色值」是**文档级约束**；`check-ui-static` 是它的**执行级闸门**；闸门的判据只覆盖了「裸色值」的一个子集。于是规则在文档里成立、在 CI 里显示 PASS、在代码里被违反——**三者同时为真**。这正是「证据链没做进架构」：违规不可被系统发现，只能靠人肉审查（本轮就是人肉审查发现的）。
- **修法**：`COLOR_RE` 补 Tailwind 命名色族：
  ```js
  const NAMED_COLOR_RE = /\b(?:bg|text|border|ring|from|via|to|fill|stroke|shadow|outline|decoration|divide|placeholder|caret|accent)-(?:black|white|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)(?:\/\d{1,3})?\b/;
  ```
  与 `COLOR_RE` 取并集；`COLOR_EXEMPT_FILES` 保持不变。

### G-02 · P1 · 闸门的自测夹具只覆盖「已知能红」的输入，盲区永不被自证
- **模块**：`client/scripts/check-ui-static.mjs`
- **证据**：`:135-140`
  ```js
  function selfTest() {
    ...
    writeFileSync(join(dir, 'src', 'Bad.tsx'), "export const X = () => <div style={{ color: '#ff0000' }} />;\n");
  ```
- **问题**：`--self-test` 的三条夹具全部用 `#hex` / 废弃图标名 / 改 Token 哈希——**恰好都是判据能命中的形态**。这是循环论证：用「判据能抓的样本」证明「判据有效」。G-01 的盲区因此永远不会被自测暴露。
- **修法**：自测夹具必须包含**应当变红但当前判据抓不到**的样本（`bg-black/40`、`bg-white`），并断言「加完判据后这三条转红」。这是「闸门自证」的正确形态：**先让闸门在已知缺陷上红，再让它绿**。

### G-03 · P1 · 没有「localStorage 脏数据」类用例，S-01 的 P0 无法被现有测试发现
- **模块**：`client/tests/`（现有用例面）
- **证据**：`device-store.ts` 的 4 个导出函数（`loadDeviceToken` / `saveDeviceToken` / `deleteDeviceTokenForSession` / `loadAllDeviceTokens`）全部依赖 `loadMapping`，而 `loadMapping` 的 `JSON.parse` 分支**没有任何形状断言**；`tsc` 因 `JSON.parse` 返回 `any` 而沉默。
- **问题**：一个「合法 JSON 但非对象」的 localStorage 值就能让应用白屏，而这条路径**既不在类型系统里、也不在测试里、也不在闸门里**。三面全空。
- **修法**：新增 `client/tests/device-store.corrupt.test.ts`，参数化 5 种脏值（`"null"` / `"[]"` / `"\"x\""` / `"123"` / `"{\"a\":1}"`），断言：① 不抛异常；② 返回 `null` / `{}`；③ 脏键被清除。**反证**：把 S-01 的守卫删掉，5 条必须全红。

### G-04 · P1 · SSE 帧丢弃无任何可观测出口，V-05 类缺陷只能靠用户报障
- **模块**：`services/stream.ts` + `stores/warningStore.ts`
- **证据**：`stream.ts:161,163` 两处 `return`（未知事件 / 坏 JSON）无计数；`warningStore.ts`（1740 字节）与 `handlers.onWarning` 通道**已存在但未接入**。
- **问题**：通道建好了、没人用。这是「证据链」的另一种缺失形态：**不是没有能力，是能力没接线**。
- **修法**：见 V-05；并在 `RunInspector` 里展示 `SSE 丢弃帧数`，让「流不完整」成为可见事实而非猜测。

### G-05 · P2 · 双主题 Token 只有「哈希基线」闸门，没有「成对/语义」闸门
- **模块**：`client/scripts/check-ui-static.mjs` + `scripts/ui-static-baseline.json`
- **证据**：`:110-119` 只比对 `design-tokens.css` 的 sha256；`:12` 注释「改 Token 必须显式改基线」
- **问题**：哈希闸门只能回答「Token 文件变了没有」，不能回答「**变对了没有**」。T-01（浅色 shimmer 用白色）、T-02（浅色 inset 与 secondary 同色）都是「哈希合法、语义错误」——改基线即可放行。
- **修法**：加两条语义断言：① dark 块与 light 块的 `--c-*` 变量名集合必须**完全相等**（对称差为空）；② light 块内 `--c-shimmer` / `--c-edge-light` 不得含 `rgba(255, 255, 255`（浅色背景上的白色效果层 = 不可见）。

### G-06 · P2 · `test:acceptance` 链里没有 `check:coverage-floor`，覆盖率地板可被绕过
- **模块**：`client/package.json`
- **证据**：`:25`
  ```json
  "test:acceptance": "npm run typecheck && npm run test && npm run check:ui-static && npm run check:file-size && npm run test:e2e"
  ```
  `:20-21` 定义了 `check:coverage-floor` / `check:coverage`，但**不在 acceptance 链里**。
- **问题**：`AGENTS.md §3` 把 `npm test` 定为 client 的验证面，而 `npm test` 是 `vitest run`（无覆盖率）。于是「覆盖率地板」这条判据存在、可手动跑、但**不在任何自动闸门上**——新增代码把覆盖率拉低不会被拦。
- **修法**：`test:acceptance` 里把 `npm run test` 换成 `npm run check:coverage`（它内部已含 `test:coverage`），或在 `test` 后追加 `&& npm run check:coverage-floor`。

### G-07 · P2 · 本轮 40+ 条发现里，只有 3 条能被现有闸门发现
- **模块**：整体
- **证据**（逐条归类）：
  | 发现类别 | 条数 | 现有闸门能否发现 |
  |---|---|---|
  | 裸色值（C-08/C-13） | 2 | ❌ G-01 盲区 |
  | 死代码（C-04/C-07） | 2 | ❌ 无 `no-unused-expressions` / 无 ESLint |
  | 陈旧闭包（C-01/C-02） | 2 | ❌ 无 `react-hooks/exhaustive-deps` |
  | 竞态/丢更新（S-02/S-08） | 2 | ❌ 无并发用例 |
  | 脏数据崩溃（S-01/L-01） | 2 | ❌ 无脏值夹具 |
  | 流式泄漏/超时（V-01/V-02/V-07） | 3 | ❌ 无泄漏/超时用例 |
  | 主题语义（T-01/T-02） | 2 | ❌ 只有哈希闸门 |
  | 断点一致性（T-05） | 1 | ❌ 无断言 |
  | 类型断言绕过（V-06/V-12/C-16） | 3 | ⚠️ 部分（`tsc` 能查 `any`，查不到 `as`） |
  | 文件行数 | — | ✅ `check:file-size` |
  | Token 哈希 | — | ✅ `check:ui-static` |
  | 废弃图标别名 | — | ✅ `check:ui-static` |
- **问题**：闸门覆盖的是「**可机械判定的形状**」（行数、哈希、图标名、`#hex`），而本轮 P0/P1 集中在「**语义与并发**」（脏数据、丢更新、泄漏、超时、主题语义）。这不是闸门不够多，是**闸门的判据维度选错了**：形状类判据已饱和，语义类判据为零。
- **修法**（按性价比排序）：
  1. **补 ESLint + 3 条规则**（`react-hooks/exhaustive-deps`、`no-unused-expressions`、`@typescript-eslint/no-unnecessary-type-assertion`）—— 一次性覆盖 C-01/C-02/C-04/C-07/C-16 五条，成本最低。
  2. **补脏数据夹具**（G-03）—— 覆盖 S-01/L-01 两条 P0。
  3. **补 SSE 泄漏/超时用例**（V-01/V-02）—— 用 `ReadableStream` 构造「永不结束」与「handler 抛错」两种假上游。
  4. **补 Token 语义断言**（G-05）—— 覆盖 T-01/T-02。
  5. **补 `check:coverage-floor` 进 acceptance**（G-06）。

---

## 阶段 ⑦ 精炼重构记录（逐文件落盘 + 验证）

> 纪律：只改 `client/src/` 下的生产代码；`tests/`、`client/scripts/` 属人所有，**未改动**，相关修复以「建议补丁」形式给出。

| # | 文件 | 对应发现 | 改动 | 落盘 |
|---|---|---|---|---|
| R-1 | `lib/device-store.ts` | S-01 / L-01（P0） | 新增 `isTokenMap` 形状守卫；`loadMapping` 对「合法 JSON 但非对象」的脏值**丢弃并清除键**，不再把 `any` 谎报成 `Record<string,string>` | ✅ 3103 → 4045 B |
| R-2 | `lib/format.ts` | L-04（P2） | `formatRelativeTime` 首行加 `Number.isFinite` 守卫，NaN 时间戳返回 `'—'` 而非 `NaN/NaN/NaN` | ✅ 2169 → 2422 B |
| R-3 | `lib/format.ts` | L-03（P1） | `copyToClipboard` 降级路径把 `removeChild` 移进 `finally`，`execCommand` 抛错时不再泄漏 textarea 节点 | ✅ 2422 → 2728 B |
| R-4 | `services/stream.ts` | V-01 / V-03 / V-04（P1+P2） | `parseAgentSSE` 主体包进 `try/finally`：`reader.cancel()` + `releaseLock?.()`；循环后补 `decoder.decode()` 收尾 flush；新增 1 MiB 单帧上限 | ✅ 8915 → 9990 B |
| R-5 | `services/stream.ts` | V-14（P1，本轮新发现） | 删除死代码 `abortAgentRun`（无超时/吞错误/返回 void，且不在 `api.ts` barrel 内、全仓无人 import），原位留注释保留证据链 | ✅ 9990 → 10383 B |
| R-6 | `services/stream.ts` | 测试替身漂移 | `reader.releaseLock?.()` 可选调用：真实 `ReadableStreamDefaultReader` 必有，测试替身没有；不改夹具（`tests/` 属人所有） | ✅ 10383 → 10637 B |
| R-7 | `stores/runStore.ts` | S-05（P1） | `applyStage` 加 `runId` 单调守卫：上一轮迟到 stage 不得改写本轮 `runId` | ✅ 4257 → 4556 B |
| R-8 | `stores/runStore.ts` | S-07（P2） | `applyDone` / `failRun` 一并 `acceptedAt: null`，等待计时器不再越过运行结束继续累加 | ✅ 4556 → 4818 B |
| R-9 | `styles/design-tokens.css` | T-02（P2） | 浅色 `--c-bg-inset` `#FFFFFF` → `#F4F4F5`，恢复「inset 比 surface 更内凹」的两级语义 | ✅ 12708 → 12915 B |
| R-10 | `styles/design-tokens.css` | T-01（P1） | 浅色 `--c-shimmer` 白色光扫 → `rgba(0,0,0,0.06)` 暗色光扫，`.shimmer-sweep` 在浅色主题下重新可见 | ✅ 12915 → 13091 B |
| R-11 | `styles/app.css` | T-03（P2） | CodeMirror 语法高亮 17 条规则统一补 `!important`（原 14 条缺失），与文件头声明的「压过 CM6 注入样式」机制一致 | ✅ 6654 → 6808 B |

### 验证实跑（EXEC，非 UNEXEC）

```
cd client && npx tsc --noEmit          → 0 error（type_check 工具实跑）
cd client && npm test                  → 59 files / 297 tests：294 passed, 3 failed
```

**3 条红是既有失败，不是本轮改动引入**，根因已定位（见 G-08）。

---

## 阶段 ⑧ 勘误（对前文两处判断的修正）

> 账本只追加可验证记录；下面两条是**本轮自我对抗**推翻的结论，保留原文不删。

### 勘误-1 · C-04 结论作废
- **原文**：「`abortAgentRun` 外层 `.catch` 是死代码，因为 `stream.ts:243` 内部已 catch」。
- **推翻依据**：`code_search abortAgentRun` 命中 4 处，`AgentWorkbench.tsx:14` 的 import 来自 `'../../services/api'`，而 `services/api.ts:8-17` 的 barrel **不包含 `./stream`**。所以 `AgentWorkbench` 拿到的是 `services/api-agent.ts:10` 的版本：
  ```ts
  export async function abortAgentRun(sessionId: string): Promise<{ ok: boolean; aborted: boolean }> {
    return send('/agent/abort', { sessionId });
  }
  ```
  它**不 catch**，`send()` 失败会抛 `ApiError`。因此 `AgentWorkbench.tsx:224` 的 `.catch(() => undefined)` **不是死代码**，而是「把中止失败静默吞掉」。
- **修正后结论（P2）**：`.catch(() => undefined)` 吞掉 `ApiError`，中止失败无任何回执；应改为 `pushToast({ message: '服务端中止未确认', variant: 'error' })`。

### 勘误-2 · V-07 降级并改写为 V-14
- **原文**：把 `stream.ts` 的 `abortAgentRun` 当作**活代码**审查（无超时、吞错误）。
- **推翻依据**：同上——`stream.ts` 的 `abortAgentRun` 不在 barrel 内，全仓无人 import，是**死代码**。
- **修正后结论**：见 V-14。

### V-14 · P1 · 同一职责两份实现，其中一份是劣化副本且无人使用（死代码）
- **模块**：`services/stream.ts`（已删除）vs `services/api-agent.ts:10`（活）
- **证据**：
  - `stream.ts` 原 `:238-244`：`fetch(...).catch(() => undefined)`，无 `signal`、无超时、返回 `Promise<void>`
  - `api-agent.ts:10-12`：`return send('/agent/abort', { sessionId })`，走 `api-http.send` → 自带 `AbortSignal.timeout(60_000)` + `parseErrorResponse` 归一化 + 返回 `{ ok, aborted }`
  - `api.ts:8-17` 的 10 条 `export *` 里**没有 `./stream`**
- **问题**：两份同名实现，一份有超时/有回执/有错误归一化，另一份全无。劣化副本因为不在 barrel 里而「看起来无害」，但它会被后来者当成可用 API 直接 import（`import { abortAgentRun } from '../services/stream'` 完全合法且能编译）。**没有任何闸门能发现死代码**：`tsc` 不报未使用的导出，项目无 ESLint、无 knip/ts-prune。
- **修法**：已删除并在原位留注释（R-5）。架构级修法：引入 `knip` 或 `ts-prune` 进 `test:acceptance`，把「无引用的导出」变成可红判据。

---

## 阶段 ⑨ 测试运行备注（目的 / 运行方式 / 预期结果）

> 按用户要求，为涉及测试运行的部分补充备注。以下备注同时以注释形式写入了对应源文件（`stream.ts` 的 `parseAgentSSE` 上方、`device-store.ts` 的 `isTokenMap` 上方）。

### N-1 · `parseAgentSSE` 分帧与资源释放（对应 R-4 / R-6）
- **测试目的**：验证三件事——① 分帧在 CRLF 与跨 chunk 边界下不丢帧；② 末帧多字节字符经 `decoder.decode()` 收尾后完整；③ **业务回调抛错时 reader 锁与底层流被释放**（这是本轮新增的不变量，旧实现无此保证）。
- **运行方式**：
  ```
  cd client && npx vitest run tests/reasoning-stream.test.ts
  cd client && npm test            # 全套
  ```
- **预期结果**：
  - 现有 5 条分帧用例全绿（`connecting → upstream_first_byte → content → done` 顺序分发）。
  - 新增用例（建议）：构造一个 `dispatch` 内 `onDelta` 抛错的假流，断言 `cancel()` 被调用一次、`releaseLock()` 被调用一次。**反证**：把 `try/finally` 去掉，该用例必须转红。
  - 已知边界：测试替身的 `reader` 没有 `releaseLock`，故生产侧用 `releaseLock?.()` 可选调用；真实浏览器环境必有该方法。

### N-2 · `loadMapping` 脏数据韧性（对应 R-1 / G-03）
- **测试目的**：证明「localStorage 里是合法 JSON 但不是对象」时，`loadDeviceToken` / `loadAllDeviceTokens` **不抛异常**、返回空结果，且脏键被清除——这是 P0 白屏的回归防线。
- **运行方式**：
  ```
  cd client && npx vitest run tests/device-store.corrupt.test.ts   # 建议新增
  ```
- **预期结果**：参数化 5 种脏值（`"null"` / `"[]"` / `"\"x\""` / `"123"` / `"{\"a\":1}"`）全部：不抛、返回 `null` 或 `{}`、`localStorage.getItem(SESSION_TOKENS_KEY) === null`。
  **反证**：把 `isTokenMap` 守卫删掉，5 条必须全红（其中 `"null"` 那条会以 `TypeError` 形式红）。

### N-3 · `applyStage` 的 runId 单调性（对应 R-7）
- **测试目的**：证明上一轮的迟到 stage 帧不会改写本轮的 `runId`，审计台不会取到上一轮数据。
- **运行方式**：
  ```
  cd client && npx vitest run tests/run-store-stage-epoch.test.ts   # 建议新增
  ```
- **预期结果**：`beginRun()` → `applyStage({ runId: 'run-A', ... })` → `applyStage({ runId: 'run-B', ... })` 后，`runId` 仍为 `'run-A'`，`stageHistory` 长度为 1。
  **反证**：删掉 `if (state.runId && stage.runId && stage.runId !== state.runId) return state;`，`runId` 会变成 `'run-B'`，用例转红。

### N-4 · 双主题 Token 语义（对应 R-9 / R-10 / G-05）
- **测试目的**：把「浅色主题的效果层不能是白色」从注释变成可红判据。
- **运行方式**：
  ```
  cd client && npm run check:ui-static        # 现有闸门（哈希 + 裸色值 + 图标名）
  node client/scripts/check-ui-static.mjs --self-test
  ```
- **预期结果**：现有闸门全绿。**建议新增两条断言**：① dark 块与 light 块的 `--c-*` 变量名集合对称差为空；② light 块内 `--c-shimmer` / `--c-edge-light` 不含 `rgba(255, 255, 255`。
  **反证**：把 `--c-shimmer` 改回白色，断言 ② 必须转红。

### N-5 · 全套验证（本轮实跑结果）
- **运行方式**：
  ```
  cd client && npx tsc --noEmit     # 或 agent.verify(package=client, checks=["typecheck"])
  cd client && npm test
  ```
- **本轮实测**：`tsc --noEmit` → **0 error**；`npm test` → **59 files / 297 tests，294 passed / 3 failed**。
- **3 条红的归属**：**既有失败，非本轮引入**，根因见 G-08。

---

## G-08 · P1 · 测试替身与 `readJsonBody` 的 `res.text()` 契约漂移，11 处 mock 已失效
- **模块**：`client/tests/*`（人所有，本轮未改）
- **证据**：
  - 生产侧 `services/api-http.ts:107-112`
    ```ts
    async function readJsonBody<T>(res: Response): Promise<T> {
      if (res.status === 204 || res.status === 205) return undefined as T;
      const text = await res.text();          // ← 走 text()
      if (text.trim().length === 0) return undefined as T;
      return JSON.parse(text) as T;
    }
    ```
    同文件 `:101-105` 的注释自述：「**旧实现无条件 `res.json()`**，空体直接抛 SyntaxError…」——说明 `readJsonBody` 曾从 `res.json()` 改成 `res.text()`。
  - 测试侧 mock 仍只有 `json()`，**没有 `text()`**。`code_search` 命中 11 处：
    `agent-workbench.mount.test.ts:34`、`audit-undo.test.ts:15`、`judge-trend-avgscore-nan.test.tsx:16`、`layout-states.test.ts:33`、`model-capability-nan-guard.test.ts:84`、`model-capability-panel.test.ts:84`、`model-market-fmtcount-nan-guard.test.tsx:75`、`rsi-dashboard.test.ts:23`、`rsi-iteration-gate-confidence-nan.test.tsx:15`、`tool-call-hydration.test.ts:39,222`
- **问题**：`get()` / `send()` 走到 `readJsonBody` 时 `res.text is not a function` → 组件数据加载失败 → 断言「文件树 20 项」拿到 0。**这是 `readJsonBody` 那次修复的连带损伤**：修好了 204 空体，打红了依赖 `res.json()` 的替身。当前实跑 3 条红（`layout-states.test.ts` 1 条 + 另一文件 2 条）即由此而来。
- **为什么闸门没拦住**：`npm test` 是红的，但 `test:acceptance` 链里 `npm test` 之后还有 `check:ui-static` / `check:file-size` / `test:e2e`——只要没人跑完整 acceptance，红就被当成「已知噪声」忽略。**红而不阻断 = 没有闸门**。
- **修法（需 `attribution=human`，`tests/` 属人所有）**：把 11 处 mock 统一升级为
  ```ts
  function jsonResponse(body: unknown, status = 200): Response {
    const text = JSON.stringify(body);
    return {
      ok: status < 400,
      status,
      text: async () => text,
      json: async () => body,
    } as Response;
  }
  ```
  并重锚 `.self-upgrade/baseline.json`。

---

## 本轮总结

- **发现总数**：46 条（P0 2 条 / P1 15 条 / P2 29 条），覆盖 6 个阶段。
- **已修复落盘**：11 处（R-1 ~ R-11），涉及 6 个文件，`tsc --noEmit` 0 error。
- **未修复（需人所有或需更大改动）**：`tests/` 的 11 处 mock（G-08）、`client/scripts/check-ui-static.mjs` 的判据盲区（G-01/G-02）、`package.json` 的 acceptance 链（G-06）、组件层 5 处裸色值（C-08，需先补 `--c-overlay-scrim` / `--c-switch-thumb` 双主题 Token）、`AgentWorkbench` 的 seq 陈旧闭包（C-01/C-02，需改 `runTask` 签名）。
- **核心结论（回答「证据链与闸门是否做进架构」）**：**没有**。现有闸门覆盖的是「可机械判定的形状」（行数、Token 哈希、图标别名、`#hex`），而本轮 P0/P1 集中在「语义与并发」（脏数据崩溃、丢更新、流泄漏、超时缺口、主题语义）。G-07 的归类表显示 46 条里只有 3 条能被现有闸门发现。**闸门不是不够多，是判据维度选错了**——形状类已饱和，语义类为零。
