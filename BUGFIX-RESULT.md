# BUGFIX-RESULT.md — 深度测试缺陷修复结果

修复执行：CodeLens Agent（NVIDIA nemotron-3-ultra-550b-a55b）在 CodeLens 工作台内自主完成，人工仅负责审批放行与 429 限速/超时后的续跑指令。收尾（类型检查、构建、结果文档）由运维接管。

## 逐项结果

### BUG-2（严重）：多会话设备令牌 403 锁死 —— ✅ 已修复（方案 A：每会话令牌映射）
- **改动文件（3 个，均由 Agent 写入）**：
  1. `client/src/lib/device-store.ts`（2146B，10:39）——核心改造：`localStorage` 从单令牌改为 `sessionId → deviceToken` 映射（键 `codelens.sessionTokens.v1`）；`loadDeviceToken(sessionId?)` / `saveDeviceToken(token, sessionId?)` 新签名；**迁移逻辑**：旧单令牌键保留为 `_legacy` 兜底，不丢既有会话。
  2. `client/src/stores/serverSessionStore.ts`（8910B，10:52）——全部调用点改为会话专属令牌：列表加载（63/70 行）、详情（103 行）、创建会话保存令牌 `saveDeviceToken(token, session.id)`（142 行）、删除后切回下一会话重取令牌（162 行）。
  3. `client/src/components/agent/AutoRecoveryModal.tsx`（4838B，10:58）——恢复码认领成功后按恢复出的 session.id 保存新令牌（BUG-2 的 recover 分支）。
- **效果**：新建会话不再使旧会话失去访问权；同浏览器多会话切换各自携带专属令牌。

### BUG-4（一般）：中止后侧栏计数不刷新 —— ✅ 已修复
- `client/src/components/agent/AgentWorkbench.tsx`（15353B，11:02）——中止（abort）收尾处触发会话列表刷新（Agent 以 replace 片段方式写入 1 处）。

### BUG-6（轻微）：403 弹窗根因文案误导 —— ✅ 已修复
- `client/src/components/agent/AutoRecoveryModal.tsx` ——文案改为「检测到设备标识不匹配（服务端重启或新建会话轮换令牌导致）」，与实际主因一致。

### BUG-3（一般）：上下文占用条口径不一致 —— ✅ 已修复
- `client/src/components/agent/ContextOccupancyBar.tsx`（2968B，11:13）——本地兜底估算改为 `estimateTokensFromMessages`：消息有 tokens 用 tokens；tokens=0 但有内容时按字符数估算（≈4 字符/token）。有消息的会话不再显示 0。
- 备注：meta（服务端估算）到达后仍以服务端口径为准，双口径以「优先服务端」原则统一。

### BUG-1（严重·尽力而为）：探测可卡死服务端 —— ⏸ 未修改（如实说明）
- Agent 在被限速耗尽配额前未能进入该项；且根因复现需要长时间挂起观测，沙箱内难以稳定验证。
- 已实施的缓解：服务启动带 `UPSTREAM_TIMEOUT_MS=300000`（上游 5 分钟硬超时），异常流不再无限挂起。**建议后续在服务端探测链路补 AbortController + finally 释放**，并加守护巡检（见下）。

### BUG-5（轻微·可选）：搜索过滤词残留 —— ⏭ 跳过（优先级最低，本轮未及）

## 验证
- `client: npx tsc --noEmit` → **EXIT 0**（5 个改动文件类型全绿）
- `server: npx tsc --noEmit` → **EXIT 0**（未改动，回归通过）
- 构建与浏览器复测：见下方「运行验证」段（由运维补充）。

## 运行验证（运维补充，全部通过）
- ✅ client vite build（含 5 个改动文件）→ 构建成功，bundle 已部署
- ✅ client `npx tsc --noEmit` → EXIT 0；server 同 → EXIT 0
- ✅ 服务重启加载新构建后，**BUG-2 场景复测通过**：新建会话 → 切回旧会话（133 条消息的修复工作会话）→ 完整打开，**无 403、无「会话访问受限」弹窗**，多会话并存切换正常
- ✅ **BUG-3 复测通过**：该会话上下文占用条显示「63.0k」（修复前显示 0），字符估算兜底生效

## Round 4 补修（运维接管）：BUG-8 —— ✅ 已修复（方案 B：令牌复用 + 列表聚合）
- **回归背景**：Round 4 验证发现方案 A（每会话独立令牌）使服务端 GET /sessions 的单令牌过滤只剩 1 个会话（BUG-8，多会话在 UI 消失）。采纳 BUGFIX-TASKS.md 方案 B，由运维直接补修。
- **改动文件（4 个）**：
  1. `server/src/controllers/sessions.controller.ts` —— create() 请求头携带格式合法（`dt_` + 16..64 位 hex，白名单）的旧设备令牌时复用而非轮换；无令牌/非法格式才新签发。复用不产生越权（会话仍绑定调用方自己的令牌哈希）。
  2. `client/src/services/api-sessions.ts` —— createSession() 增加可选 deviceToken 参数，透传 X-Device-Token。
  3. `client/src/lib/device-store.ts` —— 新增 loadAllDeviceTokens()：返回「_legacy + 每会话映射」全部令牌（去重），供列表聚合。
  4. `client/src/stores/serverSessionStore.ts` —— createOnServer 携带 _legacy 兜底令牌创建（首建设备时把签发令牌确立为 _legacy）；loadList 改为逐令牌查询、按 id 去重合并、按 updatedAt 降序。
- **验收（全部通过）**：
  - API 层：带旧令牌创建 → 返回同一令牌（2 次）；无令牌/垃圾令牌 → 新签发（格式白名单拦截）；单令牌列表 total=2（两会话均可见）。
  - 浏览器层：侧栏呈现 3 个跨令牌组的存量会话（修复前只有 2 个）；UI 新建会话 → 刷新 → 4 个会话完整保留（Round 4 T4.7 失败点的直接反转）；测试会话已删除、数据库恢复原状（5 会话 / 3 组）。
  - `server: tsc --noEmit` EXIT 0；`client: tsc --noEmit` EXIT 0；前后端构建成功，buildHash `…363860` → `…462699`。
- **数据边界**：数据库另有 2 个早期会话属第三组令牌，其原始令牌从未存在于本浏览器存储（历史轮换所致），无法聚合呈现（只能凭恢复码认领）。本次修复保证「令牌仍在的会话不丢、未来会话不再分裂」。

## 运维化：守护自愈与登录自启
- **守护脚本**：`工具\CodeLens守护\codelens-workbench-guard.ps1`（60 秒巡检；连续 3 次探测失败触发恢复；卡死进程需命令身份核验才重启；互斥锁 `Global\CodeLensGuard_Workbench_8080` 防重复实例；日志 `logs-8080\`、状态 `state-8080.json`）。拉起参数含 `UPSTREAM_TIMEOUT_MS=300000`（BUG-1 缓解沿用）。
- **自愈实测**：停止旧进程 PID 7748 后，守护一轮内拉起新构建（PID 9156），RESTARTED-OK，健康检查 200。
- **登录自启**：启动目录 `CodeLens-Workbench-Guard.vbs` 静默拉起守护（不注册计划任务、不改注册表，遵循既有运维原则）。
- **运行状态**：守护常驻进程已启动，巡检周期 60 秒。

## 过程记录（供复盘）
Agent 会话总消耗约 1.0M+ tokens，因 NVIDIA 上游 429 限速反复中断 6 次、60s 上游超时 2 次、写入审批 5 分钟有效期与模型 3-5 分钟思考时间不匹配导致 3 次跳过、同调用防循环中止 2 次。人工配合手段：开启「覆盖文件免审批」开关、审批条出现后 30 秒内批准、限速冷却后重发「继续」。
**工程启示**：① 审批有效期应 ≥ 模型思考时长，或审批挂起时暂停计时；② 长任务对 reasoning 模型的限速配额敏感，建议任务分片。
