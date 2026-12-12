# CodeLens 深度测试发现——修复任务书

你是 CodeLens 仓库的开发者。以下是真实用户深度测试后确认的缺陷清单，请逐项修复。
仓库根即你的工作区：server/（Node.js + Express + SQLite）、client/（React + Vite + TS）。
修改前先用 fs.read 读相关文件，修改后如可行请用 sys.exec 跑 `node node_modules/typescript/bin/tsc --noEmit`（client 目录下可加 `npx tsc -b --noEmit` 验证类型）或至少自检语法。

## 修复优先级与详细要求

### BUG-2（严重·最高优先级）：新建会话轮换设备令牌，同浏览器旧会话 403 锁死
- 现象：POST /api/v1/sessions 每次生成新 deviceToken，客户端 localStorage 只存最新一个；切回旧会话时旧令牌已丢，服务端校验 assertSessionOwned 失败返回 403「会话访问受限」。
- 根因位置：`server/src/controllers/sessions.controller.ts` create()（生成新令牌）；客户端令牌存储逻辑在 `client/src/stores/serverSessionStore.ts`（或 lib/storage）。
- 复现：同浏览器新建第 2 个会话 → 点侧栏第 1 个会话 → 403。
- 修复方向（择优实现，倾向方案 A）：
  - A（客户端）：设备令牌改为「每会话保存」，localStorage 维护 sessionId→deviceToken 的映射（如 codeagent.sessionTokens.v1），selectSession/detail/发消息时带对应令牌；新建会话仍用新生成令牌存入映射。迁移：旧的单令牌若存在，视为对既有会话的兜底令牌保留。
  - B（服务端）：设备绑定改为"一设备多会话"——create() 若请求头携带有效旧令牌则复用而非轮换。
- 注意：恢复码认领流程（recover）签发的新令牌也要写入映射。

### BUG-4（一般）：运行中止后侧栏消息计数不刷新
- 现象：流式中止后，侧栏会话项仍显示旧消息数（12），状态栏已是 14；切换会话后才恢复。
- 修复方向：中止（abort）收尾处触发会话列表刷新（client 侧找到中止处理路径，如 AgentWorkbench.handleStop → useAgentStream abort → 刷新 serverSessionStore.loadList 或更新对应会话 messageCount）。

### BUG-6（轻微）：恢复码弹窗根因文案误导
- 现象：403 弹窗固定写「可能是服务端重启导致」，实际主因常为新建会话轮换了设备令牌。
- 修复方向：客户端「会话访问受限」弹窗文案改为「设备标识不匹配（服务端重启或新建会话轮换令牌导致）」，位置在 AutoRecoveryModal 或类似组件。

### BUG-3（一般）：上下文占用条口径不一致
- 现象：4 条消息的会话显示 248（0%）；13 条消息的另一会话显示 0/128.0k（0%）——后者疑似未随消息累计。
- 涉及组件：client/src/components/agent/ContextOccupancyBar.tsx 及其取数 store。
- 修复方向：核实 token 估算/累计逻辑，保证有消息的会话不再显示 0；口径统一。

### BUG-1（严重·尽力而为）：设置页「测试连通性与能力」探测可卡死服务端
- 现象（前次实测）：设置页触发探测后，POST /api/v1/sessions 挂起 ≥30 秒，重启才恢复。探测走的是 agent/stream 通道，疑似流未正常关闭/锁未释放。
- 修复方向：探测请求加超时与确保 finally 释放（server 侧 agent stream 或探测专用端点）；若难以稳定复现，至少加防护性超时与错误路径的资源释放。

### BUG-5（轻微·可选）：搜索过滤词残留
- 现象：会话搜索框输入过滤词后切换会话，列表仍被过滤，用户易误读为会话丢失。
- 修复方向：SessionSidebar 切换会话/恢复弹窗时清空过滤词（或过滤态加视觉提示）。

## 交付要求
1. 逐项修复，每项说明：改了哪些文件、改法要点。
2. 类型检查通过（client: `npx tsc -b --noEmit`；server: `cd server && npx tsc --noEmit`，node_modules 在 server/ 与 client/ 下都有）。
3. 把修复总结写到 `BUGFIX-RESULT.md`（仓库根），列明每个 BUG 的处理结果与验证方式。
4. 未完成/无法在沙箱内完成的项如实说明原因。
