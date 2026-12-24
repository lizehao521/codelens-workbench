# 轮 29 · D-01 择优适配 + 会话导出 / artifacts 列表 / checkpoints 控制器 · 混合模式（诊断 → 2a 修复/精炼/增强）

> 轮次：29（2026-12-23）· 协议：v4 第 9 轮 · 四拍（①诊断 ②立项 ③执行 ④验收）完整闭环
> 开工 6 步：① 读账本 `CAPABILITY-LEDGER.md` ✓（轮 28 版）② 基线：typecheck ✓ / build ✓ / 全量 **482 文件 / 1480 suites / 3882 用例全绿**（既有红 0）③ 轮次 / 靶区（自主确定）：**D 节悬置项择优适配（D-01）+ 尚未被轮 1-20 深度处理的区域（会话导出 / artifacts 列表 / checkpoints 控制器）+ v4 能力账本巡检** ④ 模式：混合（诊断 → 2a 修复 / 精炼 / 增强；无 2b 重构 / 无 2c 新功能）⑤ 四拍 ⑥ 收尾
> 落盘：`docs/review/round29-d01-fixes.md`、`docs/review/round29-vitest.json`、`CAPABILITY-LEDGER.md`（仓库根，轮 29 更新）；未写 `.self-upgrade/`；临时探针 `docs/review/.round29-*` 全部自删；未触碰 protected 文件（check-protected 0/7）。
> D 节复核结论先行：**D-01 立单并实现（R29-C2 向后兼容分页）**；D-02 / D-03 / D-04 / D-05 逐项复核无新证据 → **维持**（理由见 R29-C6）。

---

## ① 诊断（双循环互审 → 双清单 + 闸三问）

> 靶面 = D 节悬置项（用户点名「待人工决策→择优适配」）+ 从未被轮 1-20 深度处理的模块逐条机器实测 + 能力账本巡检。
> 选靶依据：轮 23-28 已收口 code-review / 死导出 / 配置消费 / MCP 连接器 / UI 插件 / E 节剩余风险；
> 本轮不重复触碰；在「会话导出 `markdown-export.service.ts`、`artifacts.controller.ts`、`checkpoints.controller.ts`」三处做逐条实测（`renderSessionMarkdown` 直接调用、controller 直调 mock、判据覆盖核对）。
> 能力账本巡检（`node scripts/review/scan-capabilities.mjs --json`，2026-12-23）：工具 30 / 未注册 0；路由 27/27 已挂载；调度器 8；CLI 73；接线巡检 463 目标 → **仅库内 5（全 fixtures / protected 测试辅助）、零引用 0**；`deadExports` 1162 导出 → **3 个 0 引用（全在 protected 文件，不可改）**；`apiConsumers` 105 端点 / 36 未引用（静态近似）。→ 无新「已写未接线 / 零引用」可立接线单；巡检结论并入 R29-C6。

### 方向一（外循环：以代码逻辑审代码质量 → 抓未接入 / 假通过）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R29-Q1 | **中** | `services/export/markdown-export.service.ts:169-174`（`renderMessage`） | 为拿 call_id 把 `tool_calls_json` **再 parse 一遍**并按 `calls.indexOf(call)` 回原始数组取 `.id`。`calls` 是 `parseToolCallsJson` **过滤后**的数组（null/非对象已剔除），下标与原始数组不再对齐：原始数组含 `null` 前缀时 `typeof null === 'object'` 为真 → 读 `null.id` **TypeError**（实测首跑：`Cannot read properties of null (reading 'id')`）→ `GET /api/v1/sessions/:id/export.md` **整个 500**；前缀是数字/字符串时 call_id 丢成空串（信息失真）；`const audit = …; void audit;` 是死查询。protected 判据 `tests/session-export-markdown.test.ts` 13 例不含脏元素 → **假绿** | 一个坏字段 500 整个导出（违背服务头「corrupt-JSON tolerance」承诺）；call_id 失真 | C1：直接用 `parseToolCallsJson` 的 `call.id`，删重 parse 与死 `audit` 查询；补脏元素判据 |
| R29-Q2 | 中 | D-01 · `controllers/artifacts.controller.ts:58-62` + `services/artifacts/artifact.service.ts:165-170` | `GET /sessions/:sessionId/artifacts` 无分页无上限：`list()` 返回该会话全部 metadata；`?limit=2` 被忽略（实测仍返回 5 条）。轮 20 裁决「接受现状」的理由是「加 limit 属响应契约扩展」→ 本轮找到**向后兼容方案**：只加可选查询参数 + 追加响应字段，既有字段语义不变 | 大数据量响应体大；无 total/hasMore 无法翻页 | C2：`limit`（缺省 200、上限 500）/`offset`（≥0），响应追加 `total`/`limit`/`offset`/`hasMore`；非法 → 400 VALIDATION_ERROR（fail-closed） |
| R29-Q3 | 中 | `controllers/checkpoints.controller.ts` `pin` | 同 controller 的 `rollback` / `rollbackRun` / `getRun` 都先判 `service.enabled` → 409 CAPABILITY_DISABLED；**`pin` 没有这道闸**：未启用时 pin 未知 id 返回 **404 CHECKPOINT_NOT_FOUND**（实测首跑 `expected 404 to be 409`）；且未启用时仍能改 DB 保留位（`service.pin` 无 enabled 检查） | 语义误导（「能力没开」说成「快照不存在」）+ 未启用也能写保留位 | C3：`pin` 首部加与 `rollback` 同构的 409 能力闸门（顺序：能力 → 归属/404） |
| R29-Q4 | 低 | `controllers/checkpoints.controller.ts:8-20` 文件头注释 | 注释写「回滚是本能力**唯一的写操作**」「400 `{ error: '…' }`」「与另外两个闸门同一套 body 形状（**扁平的 error 字符串**）」；实现是对象错误壳 `{ error: { code, message } }` 且已有 `pin` / `rollbackRun` 两个写端点 | 文档漂移：按注释读代码会误判响应形状 | C5：按代码校正注释（零行为变化） |
| R29-Q5 | 低 | `controllers/sessions.controller.ts` 文件尾「测试运行备注（P-11）」 | 注释自认：「把随机源改回 `sha256Hex(`${Date.now()}:${Math.random()}`).slice(0, 24)`，现有断言仍全绿 —— 随机源强度这条**当前没有用例能杀**；若要补，最小用例是 stub `Math.random` 为常量后连续创建两次，令牌仍必须不同」 | 设备令牌是**可转让凭证**（按哈希鉴权/过滤会话）；旧实现在常量化环境可撞 | C4：补 CSPRNG 回归判据（stub `Math.random` + 冻结 `Date.now`，两次 create 令牌必须不同） |

### 方向二（内循环：以代码质量审查代码逻辑 → 抓裸奔）

| 编号 | 严重度 | 位置 | 现象 | 修复方向 |
|---|---|---|---|---|
| R29-B1 | 中 | `markdown-export.service.ts` 的「corrupt-JSON tolerance」承诺 | 承诺覆盖了 segments / tool_calls 顶层坏 JSON，**没覆盖「数组里混脏元素」**：null 元素直接 500（见 Q1）；判据（protected 13 例）不含该形态 | C1 补 4 例（null 前缀 / 非对象前缀 / 正常回归 / id 非字符串） |
| R29-B2 | 中 | D-01：artifacts 列表响应契约 | 既有响应只有 `sessionId`/`artifacts`，无 total/hasMore，无分页语义可断言 → 契约扩展必须同时锁死「默认 limit = 契约 + 非法参数 fail-closed」 | C2 判据 10 例（缺省/切片/越界/6 类非法参数/归属先于参数） |
| R29-B3 | 中 | `pin` 的未启用分支 | grep `tests/` 对 `/pin` / `controller.pin` **0 命中**（只有 `checkpoint-evidence.test.ts` 调 `service.pin`）→ 能力闸门缺失可无声回归 | C3 判据 3 例（未启用 409 / 启用未知 id 404 / 真值 pin 200 + false） |
| R29-B4 | 低 | P-11 备注（见 Q5） | 自认「杀不死」的随机源判据缺口 | C4 判据 1 例（见 Q5） |
| R29-B5 | 低 | `checkpoints.controller.ts` 文档 ↔ 实现 | 错误壳形状描述漂移（见 Q4），无静态对账 | C5 按代码校正；以 typecheck + 全量绿证零行为 |

### 咬合对账（空转 ↔ 裸奔 互喂）

- Q1（导出 500 / call_id 失真）↔ B1 补判据：`tests/session-export-null-tool-calls.test.ts` 4 例（首跑 3 failed）。
- Q2（D-01 无分页）↔ B2 契约判据：`tests/artifacts-list-pagination.test.ts` 10 例（回旧 controller 实跑 9 failed / 1 passed）。
- Q3（pin 无能力闸门）↔ B3 判据：`tests/checkpoints-pin-gate.test.ts` 3 例（首跑 1 failed：404 ≠ 409）。
- Q5（P-11 判据缺口）↔ B4 判据：`tests/sessions-device-token-csprng.test.ts` 1 例。
- Q4（注释漂移）↔ B5：注释校正（零行为）。
- 能力账本巡检（仅库内 5 / 零引用 0 / 死导出 3 protected）→ 无新接线/废弃单，并入 R29-C6。

### 闸三问

| 单 | 判据 | 闸门 | 账本 |
|---|---|---|---|
| R29-C1 | `tests/session-export-null-tool-calls.test.ts` 4 例（首跑 3 failed：TypeError null.id / call_id 丢空 / id=42 假 id）→ 绿；protected `session-export-markdown.test.ts` 13 例回归绿 | 全量 vitest（随 run） | §5 轮 29 + §6 会话导出维护 |
| R29-C2 | `tests/artifacts-list-pagination.test.ts` 10 例（回旧 controller 实跑 9 failed / 1 passed）→ 绿；protected artifacts 3 份 24 例回归绿 | 全量 vitest | §1 Artifacts API 行 + §5 |
| R29-C3 | `tests/checkpoints-pin-gate.test.ts` 3 例（首跑 1 failed：expected 404 to be 409）→ 绿；`checkpoint.service.test.ts` 32 / `checkpoint-evidence.test.ts` 6 / `data-plane-access.test.ts` 4 回归绿 | 全量 vitest | §5 + §6 checkpoints pin 维护 |
| R29-C4 | `tests/sessions-device-token-csprng.test.ts` 1 例（CSPRNG 回归；旧式 `sha256Hex(Date.now:Math.random)` 在 stub 下两次同值 → 会红）→ 绿 | 全量 vitest | §5 + §6 会话令牌维护（引用 P-11 备注） |
| R29-C5 | 纯注释校正（文档 diff）+ typecheck + 全量绿证零行为 | typecheck | 不适用 · 理由：注释精炼（无行为面） |
| R29-C6 | 复核 / 登记（无代码）；账本读数与 D 节逐项理由入册 | — | 不适用 · 理由：复核/登记项 |

### 变更单表（一张单只做一件事）

| 单 | 类型 | 来源 | 位置 | 验收判据（可测） | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| R29-C1 | 修复 | 空转 R29-Q1 / 裸奔 R29-B1 | `server/src/services/export/markdown-export.service.ts` | 脏 `tool_calls_json` 不 500；call_id 取过滤后元素自身 `id`；4 例绿 | 写前 `.bak` | **验收绿** |
| R29-C2 | 增强（D-01 择优适配） | 空转 R29-Q2 / 裸奔 R29-B2 | `server/src/controllers/artifacts.controller.ts` + 新判据 | 可选 `limit`/`offset`（默认 200 / 上限 500），响应追加 `total`/`limit`/`offset`/`hasMore`；非法 400；10 例绿 | `.bak` | **验收绿** |
| R29-C3 | 修复 | 空转 R29-Q3 / 裸奔 R29-B3 | `server/src/controllers/checkpoints.controller.ts` `pin` | 未启用 → 409 CAPABILITY_DISABLED；启用未知 id 仍 404；真值 pin 200 | `.bak` | **验收绿** |
| R29-C4 | 增强（判据） | 裸奔 R29-B4 / P-11 备注 | `server/tests/sessions-device-token-csprng.test.ts`（新） | stub `Math.random` + 冻结 `Date.now` 下两次 create 令牌不同且 `dt_` 24 hex | 新文件 | **验收绿** |
| R29-C5 | 精炼（文档） | 裸奔 R29-B5 / 空转 R29-Q4 | `server/src/controllers/checkpoints.controller.ts` 文件头注释 | 注释错误壳/写端点描述与实现一致（零行为） | `.bak` | **验收绿** |
| R29-C6 | 复核 / 登记（无代码） | D-02..D-05 + 能力账本巡检 | 本文件 + `CAPABILITY-LEDGER.md` | 逐项裁决/维持理由入册 | — | **已登记** |

---

## ② 执行（2a 修复 · 精炼 · 增强；无 2b 重构 / 无 2c 新功能）

### R29-C1 · 修复（Q1）：会话导出 `tool_calls_json` 脏元素不再 500

- `markdown-export.service.ts` `renderMessage`：删掉「再 parse 一遍 + `calls.indexOf(call)` 回原始数组 + `const audit …; void audit;`」，改为直接使用 `parseToolCallsJson` 已产出的 `call.id`：

  ```ts
  for (const call of calls) {
    // R29-C1：call_id 直接用 parseToolCallsJson 的同一份解析结果（call.id）。
    // 旧实现按 calls.indexOf(call) 回原始数组取 id —— 原始数组含 null/非对象时
    // 下标错位：null → 读 null.id 抛 TypeError（整个导出 500）；数字 → 产出 "42" 假 id。
    lines.push(`- \`${call.name}\`${call.id ? ` (call_id: \`${call.id}\`)` : ''}`);
  ```

- 行为：`null`/字符串/数字前缀的脏数组不再抛错；`id` 仅接受字符串（`parseToolCallsJson` 既有口径）；正常数组逐字节等价（protected 13 例回归绿）。
- 行数：255 → 253（-2）；`<300` 棘轮内。
- 红：新文件首跑 **3 failed / 1 passed**（`TypeError: Cannot read properties of null (reading 'id')` @ `markdown-export.service.ts:172`；`call_id` 丢空；`id:42` 产出 `call_id: \`42\``）；**后绿**（4/4）。
- 顺带（非行为）：删掉重复的 `safeParseJson` 调用（每个 tool call 从 2 次 parse 降到 0 次额外 parse）。

### R29-C2 · 增强（D-01 择优适配）：artifacts 列表向后兼容分页

- `controllers/artifacts.controller.ts`：
  - 新增导出常量 `ARTIFACT_LIST_LIMIT_DEFAULT = 200` / `ARTIFACT_LIST_LIMIT_MAX = 500`；
  - 新增 `readIntQuery()`（缺失 → undefined；非数字串/非整数 → NaN）；
  - `list()`：先 `loadSession()`（归属校验优先级不变）→ 校验 `limit`∈[1,500]、`offset`≥0（非法 → `400 VALIDATION_ERROR`，fail-closed，不静默纠正）→ `const all = this.artifacts.list(session.id)` → `page = all.slice(offset, offset + limit)` → 响应 `{ sessionId, artifacts: page, total: all.length, limit, offset, hasMore: offset + page.length < all.length }`。
- 契约说明：旧字段 `sessionId` / `artifacts` 原样保留；**只追加字段**（`total` / `limit` / `offset` / `hasMore`）—— 按 D-01 的「带默认 limit 语义 + 契约扩展注明」落地：默认 `limit=200` 即契约（>200 条截断，调用方按 `hasMore` 翻页），上限 500；文件头与注释均注明「向后兼容扩展」。
- 行数：81 → 135（仍 `<300` 棘轮）。
- 红：把旧 controller 从 `.bak` 还原后实跑新判据 → **9 failed / 1 passed**（`expected undefined to be 3` / `toHaveLength(2)` 实得 5 / `toEqual([])` 实得 2 条 / 6 个非法参数全部不抛错）；**后绿**（10/10）。protected `artifacts-panel.test.ts`(14) / `artifacts-panel-http.test.ts`(7) / `artifacts-read-guard.test.ts`(3) 全绿。

### R29-C3 · 修复（Q3）：`pin` 补「能力未启用」闸门

- `checkpoints.controller.ts` `pin` 首部：

  ```ts
  if (!this.service.enabled) {
    res.status(409).json({ enabled: false, error: { code: 'CAPABILITY_DISABLED', message: 'CHECKPOINT_ENABLED 未开启', hint: '在 server/.env 设置 CHECKPOINT_ENABLED=1 后重启服务即可启用工作区快照' } });
    return;
  }
  ```

- 顺序与 `rollback` 一致（能力闸门先于归属/404）；启用路径不变（未知 id 仍 404、真值 pin 200）。
- 红：新文件首跑 **1 failed / 2 passed**（`expected 404 to be 409`）；**后绿**（3/3）。`checkpoint.service.test.ts` 32 / `checkpoint-evidence.test.ts` 6 / `data-plane-access.test.ts` 4 回归绿。

### R29-C4 · 增强（判据 · P-11 备注）：设备令牌 CSPRNG 回归判据

- 新 `tests/sessions-device-token-csprng.test.ts`：`vi.spyOn(Math,'random').mockReturnValue(0.123456789)` + `vi.spyOn(Date,'now').mockReturnValue(1_700_000_000_000)`，连续两次 `SessionsController.create`（无设备令牌头）→ 两次 `deviceToken` 均匹配 `/^dt_[0-9a-f]{24}$/` 且**不相等**。
- 当前实现 `dt_${randomBytes(12).toString('hex')}` 即绿（判据补强型）；旧式 `sha256Hex(Date.now:Math.random)` 在同等 stub 下两次同值 → 该判据会红（反证：这正是 P-11 备注要求的「最小用例」）。
- **不改生产代码**（仅补闸）。

### R29-C5 · 精炼（Q4）：checkpoints.controller 文件头注释按代码校正

- `checkpoints.controller.ts:8-20`：把「回滚是唯一写操作 / 400 扁平字符串 / 同一套 body 形状（扁平的 error 字符串）」改为实际实现口径：能力未启用 409 `{ enabled:false, error:{code:'CAPABILITY_DISABLED', message, hint} }`；缺确认头 400 `{ error:{code:'CONFIRM_HEADER_REQUIRED', message} }`；快照不存在 404 `{ error:{code:'CHECKPOINT_NOT_FOUND', message} }`；注明 `pin` / `rollbackRun` / `getRun` 与 rollback 同构先判能力开关。
- 零行为变化（纯注释）；行数 185 → 194（含 C3 的闸门 + 注释）。

### R29-C6 · 复核 / 登记（无代码）

- **D-01**：立单并实现（R29-C2）→ 向后兼容分页落地。
- **D-02（治理层默认休眠）**：复核 `gateFor()` 仍无签发入口；最小启用方案需「会话创建时 issueRoot + 14/30 工具能力映射补齐 + 未映射工具 fail-closed 语义」，属产品签发范围（向后兼容红线）→ **维持默认休眠**；本轮不擅动。
- **D-03（adapt-merge 非 .json 契约红线）**：复核 `adapt-merge.service.ts` 仍以 `AdaptChange.description` 当文件内容、`merge-atomicity.test.ts`（protected）钉死；无替代内容源（AdaptChange 无 content 字段，加字段=契约变更）→ **维持红线**。
- **D-04（能力账本）**：账本已在仓库根（轮 21 建，本轮更新）→ 不立单。
- **D-05（Dogfooding 巡检）**：本轮 `--json` 实测：仅库内 5（3 fixture + 2 process-death 辅助，全在 protected 测试引用）、零引用 0、死导出 3（全 protected 不可改）、apiConsumers 36 未引用（静态近似：`${BASE}/checkpoints/runs/${id}/rollback` 这类动态拼接仍匹配不到）→ 无新「已写未接线」可立接线单。
- **E 节**：轮 28 已逐项处置（5 修 / 2 补强 / 10 维持 / 1 登记）→ 本轮不重开。

### 文件 / 备份 / 清理

- 改（3 源码）：`server/src/services/export/markdown-export.service.ts`（1 次 edit）、`server/src/controllers/artifacts.controller.ts`（4 次 edit + 1 次回滚复位 + 1 次恢复）、`server/src/controllers/checkpoints.controller.ts`（2 次 edit）。
- 新（4 判据）：`server/tests/session-export-null-tool-calls.test.ts`、`server/tests/artifacts-list-pagination.test.ts`、`server/tests/checkpoints-pin-gate.test.ts`、`server/tests/sessions-device-token-csprng.test.ts`。
- 新（文档）：`docs/review/round29-d01-fixes.md`（本文件）、`docs/review/round29-vitest.json`。
- 写前备份：`codelens-run/backups/`（时间戳 `.bak`，含 20261223-100257 / 100321 / 100325 / 100330 / 100334 / 100456 / 100516 等）。
- 未写：`.self-upgrade/`、`.env*`、`codelens-run/`（仅由工具自动备份）、client（写范围外）；未改 protected（0/7 命中）。
- 临时探针 `docs/review/.round29-*`（stats/sizes/grep/srcgrep/scan/runscan/lines/filegrep/copy/p1..p20/tmp-note/fixed-artifacts-controller）全部自删；`round29-baseline-vitest.json` 自删。

---

## ③ 测试备注

- **C1（修复）**：`server/tests/session-export-null-tool-calls.test.ts`（4 例）。目的：锁住「脏 `tool_calls_json` 不 500 + call_id 取过滤后元素自身 id」。运行：`cd server && node node_modules/vitest/vitest.mjs run tests/session-export-null-tool-calls.test.ts`。预期：4/4 绿（首跑 3 failed）。
- **C2（增强）**：`server/tests/artifacts-list-pagination.test.ts`（10 例：缺省全量 + total/limit/offset/hasMore；limit/offset 跨页拼接 = 全量顺序 + hasMore；offset 越界空页；`it.each` 6 类非法参数 400；归属校验先于参数校验 403）。运行：`… run tests/artifacts-list-pagination.test.ts`。预期：10/10 绿（旧 controller 下 9 failed / 1 passed）。
- **C3（修复）**：`server/tests/checkpoints-pin-gate.test.ts`（3 例：未启用 409 CAPABILITY_DISABLED；启用未知 id 404；真值 pin 200 true/false）。运行：`… run tests/checkpoints-pin-gate.test.ts`。预期：3/3 绿（首跑 1 failed）。
- **C4（判据）**：`server/tests/sessions-device-token-csprng.test.ts`（1 例）。运行：`… run tests/sessions-device-token-csprng.test.ts`。预期：1/1 绿；对旧式随机源会红（反证见文件头）。
- **回归集**：protected `session-export-markdown.test.ts` 13、`artifacts-panel*.test.ts` 24、`checkpoint.service.test.ts` 32、`checkpoint-evidence.test.ts` 6、`data-plane-access.test.ts` 4 全绿。
- **全量**：`cd server && node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round29-vitest.json` → **486 文件 / 1488 suites / 3900 用例全绿**（基线 482/1480/3882 → +4 文件 / +8 suites / +18 用例；failed=0，pending=0，success=true）。

---

## ④ 验收对账表

| 编号 | 所属轮次 | 类型 | 来源（空转·裸奔·未接线·结构债·需求） | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R29-C1 | 29 | 修复 | 空转 R29-Q1 / 裸奔 R29-B1 | 会话导出 `tool_calls_json` 脏元素容错：call_id 用 `call.id`；删重 parse + 死 `audit`；4 例判据 | — | **验收绿** |
| R29-C2 | 29 | 增强 | 空转 R29-Q2 / 裸奔 R29-B2（D-01 择优适配） | artifacts 列表向后兼容分页（默认 200/上限 500/`total`/`hasMore`/非法 400）；10 例判据 | — | **验收绿** |
| R29-C3 | 29 | 修复 | 空转 R29-Q3 / 裸奔 R29-B3 | checkpoints `pin` 补能力闸门（未启用 409 CAPABILITY_DISABLED）；3 例判据 | — | **验收绿** |
| R29-C4 | 29 | 增强 | 裸奔 R29-B4（P-11 备注） | 设备令牌 CSPRNG 回归判据（stub Math.random + 冻结 Date.now）；1 例 | — | **验收绿** |
| R29-C5 | 29 | 精炼 | 裸奔 R29-B5 / 空转 R29-Q4 | `checkpoints.controller.ts` 错误壳/写端点注释按实现校正（零行为） | — | **验收绿** |
| R29-C6 | 29 | 复核/登记 | D-02..D-05 + 能力账本巡检 | D-02/D-03/D-04/D-05 维持（理由入册）；巡检：仅库内 5 / 零引用 0 / 死导出 3 protected / apiConsumers 36 未引用近似 | — | **已登记** |

### 守护门禁（实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| build | `node node_modules/typescript/bin/tsc`（server）+ `node scripts/build-hash.mjs`（根） | tsc 0 错；buildHash `unknown-1797994691333`（02:58:11Z） | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round29-vitest.json`（cwd=server） | **486 文件 / 1488 suites / 3900 用例全绿**（基线 482/1480/3882 → +4/+8/+18；failed=0，pending=0，success=true） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs` | 83=83，独立读取键=1 | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs` | 1217/1217 达标 / 0 越线（豁免 91） | 0 |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **10/10 PASS**（endpoints=105; unreferenced=36; exports=1162; dead=3） | 0 |
| D4 核对 | `node scripts/review/check-protected.mjs`（7 路径） | **0/7 命中 protected**（727 baseline） | 0 |
| 重锚体检 | `node scripts/reanchor-baseline.mjs --check` | baseline 727 / 现扫 731；**drift 0** / missing 0 / **added 4**（新增 4 判据文件） | 0 |

### 能力账本更新（`CAPABILITY-LEDGER.md`，本轮已落盘）

- 文首读数：轮 29 扫描（2026-12-23）——工具 30 / 29 `.tool.ts`（未注册 0）；路由 27/27；调度器 8；CLI 73；接线巡检 463（仅库内 5、零引用 0）；apiConsumers 105 → 未引用 36；死导出 1162 → 3（全 protected）；全量 **486 文件 / 3900 用例**。
- §1 Artifacts API 行：补「R29-C2 可选分页（limit/offset；默认 200 / 上限 500；响应追加 total/limit/offset/hasMore；非法 400；判据 `tests/artifacts-list-pagination.test.ts` 10 例）」。
- §4：scan-capabilities 读数更新（exports 1162 / dead 3）；vitest 汇总 486/3900；重锚 `--check` 727/731（drift 0 / added 4）。
- §5：新增「D-01 + 三处小修（轮 29 · R29-C1..C6）」段；§6：新增 artifacts 分页 / 会话导出 call_id / checkpoints pin 闸门三条维护口径。

### 收口结论

轮 29 以 **D 节悬置项（D-01）择优适配 + 从未被轮 1-20 深度处理的模块（会话导出 / artifacts 列表 / checkpoints 控制器）** 为靶，逐条机器实测后收口：
1. **D-01 落地**：artifacts 列表向后兼容分页（只加可选查询参数 + 追加字段；缺省 limit=200 即契约；非法 400 fail-closed）；判据 10 例（旧 controller 实跑 9 failed → 绿）。
2. **修掉一个真 500**：会话导出 `tool_calls_json` 含 `null`（或非对象前缀）时 `renderMessage` 读 `null.id` → TypeError → 整个导出 500；改为直接用 `parseToolCallsJson` 的 `call.id`（顺带删重 parse + 死查询）；判据 4 例（首跑 3 failed → 绿）。
3. **补齐 `pin` 能力闸门**：未启用时 409 CAPABILITY_DISABLED（旧为误导性 404）；判据 3 例（首跑 1 failed → 绿）。
4. **补上 P-11 自认的无判据缺口**：设备令牌 CSPRNG 回归判据（stub Math.random + 冻结 Date.now → 令牌必须不同）。
5. **注释漂移校正**：checkpoints.controller 错误壳 / 写端点描述按实现校正（零行为）。
6. **复核维持**：D-02 默认休眠 / D-03 契约红线 / D-04 账本已在 / D-05 巡检无新项。
7. 全量 **486 文件 / 1488 suites / 3900 用例全绿**；9 项门禁全绿 exit 0；D4 drift 0 / added 4（只提案）。

### 剩余风险（入册）

1. **D4 added 4 未入 protected**（本轮 4 个新判据文件：`session-export-null-tool-calls` / `artifacts-list-pagination` / `checkpoints-pin-gate` / `sessions-device-token-csprng`）→ 只提案（`reanchor-baseline.mjs --apply --reason="轮 29：新增 4 判据纳入 protected"`），不自动重锚。
2. **D-02 治理层仍默认休眠**（`gateFor()` 无签发入口；产品签发项）→ 维持。
3. **D-03 adapt-merge 非 .json 红线**（description 当文件内容，protected 钉住）→ 维持。
4. **apiConsumers 仍为静态近似**（36 未引用；如 `${BASE}/checkpoints/runs/${id}/rollback` 动态拼接匹配不到）→ 维持。
5. **`AGENT_TOKEN_BUDGET_MAX_FACTOR` 写-only**（产品裁决项，E-02）→ 维持。
6. **3 protected 死导出**（不可改）→ 维持。
7. **`server/config/plugins.json` 历史残留**（`server/config/` 写范围外）→ 待 guardian / 用户清理。
8. **行数棘轮零余量**：`mcp-manager.service.ts` 357/358、`runtime.ts` 534/534（本轮未触碰）→ 维持登记。
9. **会话导出 `renderMessage` 的 role tool 审计行仍只按 `tool_call_id` 找**（与 call_id 修复不冲突；未改语义）→ 观察项。
10. **`checkpoints.controller.ts` `list` 在 `sessionId` 缺失时的全局枚举** 依赖 `ownedSessionIds` 过滤（既有设计，本轮未改）→ 维持。

### D4 重锚提案（模型只提案；guardian 执行）

```
node scripts/reanchor-baseline.mjs --apply --reason="轮 29：新增 4 判据纳入 protected（session-export-null-tool-calls / artifacts-list-pagination / checkpoints-pin-gate / sessions-device-token-csprng）"
```

> 前置：`--check` 已确认 drift 0 / missing 0；added 4 全为新增判据文件。写前自动备份 + 追加 baseline-audit.jsonl。
