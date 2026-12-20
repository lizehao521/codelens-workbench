# CODE-REVIEW-RESULT.md — 核心代码质量与逻辑审查报告

**审查执行**：TeleAgent（直接代码审查），2026-12-09
**审查范围**（4 个核心目录的核心文件，共 24 文件实读）：
- `server/src/controllers`：sessions.controller.ts、agent.controller.ts（流式头处理）、plan.controller.ts、artifacts.controller.ts（归属校验注释口径）
- `server/src/services/memory`：session.repository.ts、session-access.ts、message.repository.ts、anchor.repository.ts、anchor.service.ts、approval.repository.ts、provider-capability.repository.ts、retention-policy.ts
- `server/src/services`（关联）：recovery.service.ts、judge/deep-assessor.ts（预算段）、code-review/adversary.service.ts、annotate.service.ts、fullstack-adapt/fullstack-adversary.service.ts
- `client/src/stores`：serverSessionStore.ts、toolCallStore.ts、uiStore（接口面）
- `client/src/lib`：device-store.ts、api-sessions.ts、api-http.ts、agent-request.ts
- 审查方式：逐文件人工实读 + 本日四轮真实运行实测（对抗式压力：2.97M/3.34M token 超限、OOM、空回复、流式断流均有实证）

---

## 阶段一：问题清单（按严重度分级）

### 严重（S）

| # | 文件 / 位置 | 问题 | 修复建议 |
|---|---|---|---|
| S-1 | `server/src/services/agent/`（agent-loop 流式链路，跨文件） | **流式响应无 idle 超时**：上游中途断流时服务端永久等待（本日两次实测：9 分钟与 5 分钟挂起，只能手动中止；UPSTREAM_TIMEOUT_MS 仅保首字节） | 流级看门狗：N 秒（建议 120s）未收到任何 chunk 即 abort 本轮并向客户端发 `stream_timeout` 事件，Agent 可自动重试 |
| S-2 | `server/src/services/memory/context 压缩链`（ContextManager + agent-loop） | **上下文压缩自检失败 → 整任务回退、零产物**：两轮实测 2.97M / 3.34M token 全损（82/95 次工具调用白做）。模型超窗口才触发压缩，且压缩摘要缺要素即判失败 | 压缩前先强制落盘（write-before-compact）：把已执行工具与已有发现写入工件；压缩自检失败时降级为「停止读取+输出已有结论」，不整体回退 |
| S-3 | `server/src/`（部署面，本日已修） | **Node 默认堆 ~2GB，长流式任务 OOM 崩溃**（实测 2199MB FATAL，服务进程直接死亡） | ✅ 已修：守护脚本拉起带 `--max-old-space-size=3072`（工具\CodeLens守护\codelens-workbench-guard.ps1） |
| S-4 | `client/src/lib/agent-request.ts:25`（本日已修） | **maxTokens 硬编码 2048**：重推理模型（reasoning 先吃预算）正文全被推理挤空（实测 openpangu 空回复，上游原文「the whole output spent on reasoning」） | ✅ 已修：默认 16384；服务端 schema 上限 1,048,576 兜底（A-16 设计已预留） |

### 高（H）

| # | 文件 / 位置 | 问题 | 修复建议 |
|---|---|---|---|
| H-1 | `server/src/services/memory/anchor.service.ts:9-28` | **模块级可变全局 `_db` + 构造器参数被丢弃**：`constructor(db?: Db) { this.db = _db; }` —— 传入的 db 完全未用，隐式依赖 `setDb()` 先被调用；未调用时 `_db` 为 undefined，首个查询即崩。时间耦合不可见、不可测 | 删掉全局 `_db`/`setDb`；构造器注入 `constructor(private readonly db: Db)`；服务在 compose 时显式传 db |
| H-2 | `client/src/stores/serverSessionStore.ts:loadList`（BUG-8 修复引入） | **N 令牌串行拉取**：`for (const t of loadAllDeviceTokens()) await listSessions(t)` —— 每令牌一次串行 HTTP（~50-200ms/次）；历史遗留令牌数量随时间增长（每旧会话一个），`device-store` 映射只增不减 | ① `Promise.all` 并行化；② 服务端加「按多令牌聚合列表」端点；③ 迁移完成后清理 `_legacy` 之外的每会话令牌映射（见 M-4） |
| H-3 | `server/src/services/memory/message.repository.ts:41-47` | **seq 分配竞态窗口**：`SELECT MAX(seq)+1` 与 INSERT 非原子；同进程同步执行无碍，但**多进程并发**（本日守护双重拉起实测出现过两个 `node dist/app.js`）会撞唯一索引抛裸异常 500 | `insert()` 包 `db.transaction()`；或多进程根因已由守护竞态防护修复（S 级守护修复），再兜一层事务更稳 |

### 中（M）

| # | 文件 / 位置 | 问题 | 修复建议 |
|---|---|---|---|
| M-1 | `server/src/services/memory/anchor.repository.ts:112-150`、`anchor.service.ts:74-76` | **LIKE 通配符未转义**：`%${query}%` 直接拼接用户输入（参数化无 SQL 注入，但 `%`/`_` 通配符注入会扭曲搜索结果与计分） | `query.replace(/[%_]/g, ch => '\\'+ch)` + `ESCAPE '\'` 子句 |
| M-2 | `server/src/services/memory/anchor.repository.ts:134-147` | **match_count 计分语义偏差**：SQLite `LIKE` 返回 0/1，`((title LIKE ?)+(content LIKE ?))` 每词每字段最多计 1，与注释「count term occurrences」不符；得分粒度粗 | 注释改口径（field-match 计数）或改 `LENGTH(x) - LENGTH(REPLACE(x, term, ''))` 真实计数 |
| M-3 | `client/src/stores/toolCallStore.ts:126-154` | **重复 tool_call 事件覆盖丢失状态**：同 callId 再次 upsert 时，`progress/endedAt/error/resultText/diff/review` 等字段全部丢弃（SSE 重放或审批后补发场景下状态回退） | 合并语义：`{...prev, ...incoming}` 保留非 undefined 的旧字段；或显式 `resetForRerun` 才清空 |
| M-4 | `client/src/lib/device-store.ts`（映射增长） | **每会话令牌映射无淘汰**：方案 A 时期的历史映射项永远留存；聚合查询负担线性增长 | 服务端方案 B（已上线）生效后，一次性迁移清理：仅保留 `_legacy` 与当前活跃会话令牌 |
| M-5 | `server/src/services/memory/provider-capability.repository.ts:71-72` | **可选布尔语义丢失**：`retainReasoningContent ? 1 : 0` 把「未探测(undefined)」与「探测为 false」都归 0；同文件 `supportsFunctionCalling` 却显式区分 null | 与 supportsFunctionCalling 对齐：`input.retainReasoningContent === undefined ? null : input.retainReasoningContent ? 1 : 0` |
| M-6 | `server/src/services/memory/session.repository.ts`（截断口径） | **title 双口径**：`patch()` 截 200、`generateTitleFromFirstMessage` 截 50，各自魔法数 | 统一 `TITLE_MAX` 常量并注释口径 |

### 轻微（L）

| # | 文件 / 位置 | 问题 | 修复建议 |
|---|---|---|---|
| L-1 | `anchor.service.ts:120-123` | 注释掉的 isDoc 分支与死代码（`slugify` 导出未被本文件用） | 删除或恢复；`extractFromMessage` 的 `messageId` 参数未用 |
| L-2 | `anchor.service.ts:85` | `.get(sessionId, slug as string)` 冗余类型断言 | 删 as string |
| L-3 | `approval.repository.ts:175-184` | `recordMismatch` 更新后单独 `get()` 读计数，非原子（并发下返回值可能过期） | 返回 `RETURNING mismatch_count`（node:sqlite 支持）或接受陈旧仅作展示 |
| L-4 | `anchor.repository.ts:117-132` | 参数数组三段式手工拼装（SELECT/session/WHERE/LIMIT 顺序约定全靠注释），易碎 | 具名参数或 SQL 构造器消除此类错位 bug |
| L-5 | `serverSessionStore.ts`（失败分支） | loadList 出错时侧栏无空态提示（仅 lastError 静默） | UI 上把 lastError 映射到侧栏空态文案 |

### 平台级对抗实测记录（本日四轮，全部有证据）

| 轮次 | 任务形态 | 结果 | 根因 | 处置 |
|---|---|---|---|---|
| 1 | 全量审查（原始指令） | RUN_ERROR 回退，2.97M token 全损 | 128k 窗口装不下全仓 | 拆小任务 |
| 2 | 同任务「继续」 | RUN_ERROR 回退，3.34M token | 同上 + 模型无视限额指令 | 拆小任务 |
| 3 | 4 目录拆小任务 | 空回复（0.1s 失败） | maxTokens=2048 被推理吃空 | ✅ 修 16384 |
| 4 | 同任务（修复后） | 流式断流挂起 | 上游静默断流 + 无 idle 超时 | 手动中止；S-1 建议跟踪 |

---

## 阶段二：精炼重构方案（最关键 5 项）

> 说明：不做全量重写（多文件全量贴码体积超交付需要）；以下为可直接落地的关键修改，每项含目标文件、改法与代码片段。

### 1. anchor.service.ts —— 构造器注入替代全局 `_db`（H-1）

```ts
// 前（问题）：
let _db: Db;
export function setDb(database: Db) { _db = database; }
export class AnchorService {
  private readonly db: Db;
  constructor(db?: Db) { this.db = _db; }   // 参数被丢弃，隐式全局
}

// 后（修复）：
export class AnchorService {
  constructor(private readonly db: Db) {}   // 显式注入，未初始化即编译期可见
  async storeAnchors(anchors: InsertAnchorInput[]): Promise<number> {
    if (anchors.length === 0) return 0;
    return this.db.transaction(() => {
      for (const a of anchors) this.db.run(`INSERT INTO anchors ...`, [...]);
      return anchors.length;
    });
  }
}
// compose 处：new AnchorService(db)；删除 setDb 与模块级 _db。
```

### 2. serverSessionStore.ts —— loadList 并行化 + 令牌收敛（H-2 + M-4）

```ts
loadList: async () => {
  set({ listLoading: true, lastError: null });
  try {
    const tokens = loadAllDeviceTokens();
    // 并行拉取所有令牌组（原串行 ~N×RTT）
    const results = await Promise.all(tokens.map((t) => listSessions(t).catch(() => null)));
    const merged = new Map<string, ServerSession>();
    for (const data of results) {
      if (!data) continue;                    // 单令牌失败不拖垮整个列表
      for (const s of data.items) merged.set(s.id, s);
    }
    const items = [...merged.values()].sort((a, b) => b.updatedAt - a.updatedAt);
    ...
```

### 3. message.repository.ts —— insert 包事务（H-3）

```ts
insert(input: InsertMessageInput): MessageRow {
  return this.db.transaction(() => {           // MAX(seq)+1 与 INSERT 原子化
    const seqRow = this.db.get<{ next: number }>(
      'SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM messages WHERE session_id = ?',
      [input.sessionId],
    );
    return this.insertWithSeq(input, seqRow?.next ?? 1);
  });
}
```

### 4. toolCallStore.ts —— upsert 保留既有状态（M-3）

```ts
upsertToolCall: (payload, messageId, now) =>
  set((state) => {
    const prev = state.byId[payload.callId];
    const call: ToolCallVM = {
      ...prev,                                 // 先保留（重放不丢结果/错误/review）
      callId: payload.callId,
      name: payload.name,
      ...(payload.displayName ? { displayName: payload.displayName } : {}),
      category: payload.category,
      source: payload.source ?? 'builtin',
      risk: payload.risk,
      approvalMode: payload.approvalMode,
      arguments: payload.arguments,
      status: payload.approvalMode === 'none' ? 'running' : 'pending',
      iteration: payload.iteration,
      startedAt: prev?.startedAt ?? now,
    };
    ...
```

### 5. 流式 idle 看门狗（S-1，服务端 agent-loop）

```ts
// agent-loop 每轮流式读取处（openai-compatible.adapter 的 SSE 消费循环）：
const IDLE_TIMEOUT_MS = 120_000;
let lastChunkAt = Date.now();
const idleWatchdog = setInterval(() => {
  if (Date.now() - lastChunkAt > IDLE_TIMEOUT_MS) {
    controller.abort('stream_idle_timeout');   // 中止挂死的 fetch
    emit({ type: 'error', code: 'STREAM_IDLE_TIMEOUT',
           message: '上游 120 秒无任何数据，本轮已中止，可重试' });
  }
}, 5_000);
// 每个 chunk 到达时：lastChunkAt = Date.now();
// finally：clearInterval(idleWatchdog)
```

---

## 阶段三：测试运行备注说明

> 目的：重构落地后用最小成本验证行为不变/缺陷修复。按「测试目的 → 运行方式 → 预期结果」三段式。

**T-1 会话与令牌回归（对应 BUG-8 修复与 H-2 重构）**
- 目的：多令牌聚合列表、令牌复用、刷新后完整性不回退。
- 运行：`cd codelens-workbench/server && npm run test:unit`（仓储与恢复码单测）+ 浏览器手工：新建会话→刷新→侧栏应显示既有全部会话。
- 预期：单测 EXIT 0；侧栏会话数不因刷新减少；新建会话返回的 deviceToken 与旧令牌一致（复用语义）。

**T-2 消息仓储并发（对应 H-3 事务化）**
- 目的：seq 分配在并发/多写下不再抛裸异常。
- 运行：`cd server && npx vitest run --pool=forks --maxWorkers=4 src/services/memory`（含 message.repository 相关用例；如缺并发用例，补一条「同 session 100 次并发 insert 全部成功且 seq 连续」）。
- 预期：EXIT 0；无 SQLITE_CONSTRAINT（unique index uq_messages_session_seq）报错。

**T-3 工具调用状态（对应 M-3 upsert 合并）**
- 目的：重复 tool_call 事件不再清空既有结果/错误/复核状态。
- 运行：`cd client && npm run test`（vitest；补用例：upsert 同 callId 两次，断言 summary/error 保留）。
- 预期：EXIT 0；重放后卡片仍显示首次结果与错误信息。

**T-4 anchor 服务（对应 H-1 构造注入与 M-1 转义）**
- 目的：显式注入后行为不变；搜索含 `%`/`_` 的词不再扭曲结果。
- 运行：`cd server && npx vitest run src/services/memory`；补「query='100%' 只匹配字面 100%」用例。
- 预期：EXIT 0；含通配符查询返回精确字面匹配集。

**T-5 流式看门狗（对应 S-1，需 mock 上游）**
- 目的：上游断流 120s 后自动中止并报 STREAM_IDLE_TIMEOUT，不永久挂起。
- 运行：`cd server && npx vitest run`（新增用例：mock adapter 收首个 chunk 后停发，断言 2 秒内收到 error 事件——测试里把 IDLE_TIMEOUT_MS 缩短注入）。
- 预期：EXIT 0；无测试超时挂起。

**T-6 全量门禁（发版前）**
- 目的：类型与静态检查不回退。
- 运行：`cd server && npm run typecheck && cd ../client && npm run typecheck && npm run test`。
- 预期：全部 EXIT 0。

---

*报告完。问题清单 20 项（严重 4、高 3、中 6、轻微 5 + 平台实测 4 轮）；其中 3 项本日已修复落地（S-3/S-4/守护竞态），其余为待办建议。*
