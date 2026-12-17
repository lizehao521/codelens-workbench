
---

# RSI-REVIEW-LOG-NEW41 · 分轮互审（承接 NEW40）

> 轮次铁律：上一轮未验收绿不开下一轮；上一轮补的判据下一轮流用；跨轮同因只登记一次。

## 轮次表

| 轮 | 靶区 | 状态 |
|---|---|---|
| 轮 1 | `server/src/services/agent/`（slot-config / run-reasoner-slot / agent-finish） | 绿 |
| 轮 2 | `server/src/services/rsi/`（defect-registrar） | 绿 |
| 轮 3 | `server/scripts/`（门禁/判据） | 绿 |
| 轮 4 | `client/src/stores/` + `client/src/components/product/` | 绿 |

---

## 轮 1 · `server/src/services/agent/`

### 双清单
- **A-4（空转，P2）**：`resolveReasonerTimeoutMs` 表未命中静默回落静态 25s，无 trace、无计数。模型名带 provider 前缀或上游改名 → 查表必 miss → 退回 25s（正是当初被迫调走的那个值），系统里没有任何记录说「表没命中」。
- **B-3（裸奔，P1）**：`reasonerBaseUrl` 被 `run-reasoner-slot.ts:68` 消费，但 `agent.schema.ts` 无该字段声明、无 URL/内网校验 → 契约没锁死，SSRF 裸奔入口。
- **B-5（裸奔，P2）**：跨 Provider 判定与自带密钥分支的优先级未锁死。

### 三档改动
| 档位 | 文件 | 内容 |
|---|---|---|
| 增强 | `slot-config.ts:74-99` | `resolveReasonerTimeoutMs` 增加 `obs.onMiss` 回调；`model` 为空与表未命中两条路径都触发 |
| 增强 | `run-reasoner-slot.ts:102-104` | 调用方注入 `onMiss → recordSpan({name:'slot:timeout-miss'})`，miss 可回查 |
| 修复 | `agent.schema.ts:93-100` | `reasonerBaseUrl` 显式声明：`z.string().trim().min(1).max(512).refine(isSafeCustomBaseUrl)` |
| 增强 | `agent.schema.ts:127-146` | 三元组配对：`reasonerApiKey` / `reasonerBaseUrl` 单独出现 → 400（此前被 `resolveSlot` 静默忽略） |

**为什么必须补三元组配对**：`slot-config.ts:124` 是 `if (!slotProvider || !slotModel) return { mode: 'disabled' }`——只给 apiKey 不给 provider，整份配置被静默丢弃。用户以为「已配置自带密钥」，实际下一次请求就降级回执行模型。静默忽略比报错更贵。

### 验收
- `tsc --noEmit`：0 错误
- `tests/slot-reasoner.test.ts`：22/22 通过
- `tests/agent-schema-slot-contract.test.ts`（新建）：8/8 通过

---

## 轮 2 · `server/src/services/rsi/`

### 双清单
- **B-1′（裸奔，P1）**：`writeToBacklog` 用 `writeFileSync` 直写目标路径，非原子。崩溃/磁盘满留下截断 JSON，`readBacklogFrom` 的 `catch` 把它读成 `{ entries: [] }` → 整份 backlog 历史静默清空。
- **B-2（裸奔，P1）**：写盘失败只 `console.warn`，函数照常返回「本应写入」的数组 → 回执说登记了 N 条，磁盘 0 条。审计面与真实字节不符。
- **B-4（裸奔，P2）**：`agent-finish.ts` 空 catch，登记失败零痕迹。
- **B-6（裸奔，P3）**：`agentActionable` 策略硬编码在扫描分支里，无判据。

### 三档改动
| 档位 | 文件 | 内容 |
|---|---|---|
| 修复 | `defect-registrar.ts` | 临时文件 + `renameSync` 原子替换；失败清理 tmp 并返回 `[]` |
| 精炼 | `defect-registrar.ts:172` | `readBacklog()` 委托 `readBacklogFrom(BACKLOG_PATH)`，删除重复解析 |
| 增强 | `defect-registrar.ts:76-79` | `isAgentActionable` 抽为纯函数，扫描分支统一调用 |
| 修复 | `agent-finish.ts:122-131` | 删除 `sse.emit('delta', '【缺陷登记】…')`；扫描数≠登记数时 warn；空 catch 改 `catch(e)` + warn |

**精炼等价性**：`readBacklogFrom` 与 `readBacklog` 逐行同构（`existsSync` → `readFileSync` → `JSON.parse` → `Array.isArray(parsed.entries)` → `catch` 返回空），唯一差异是路径来自参数。

### 验收
- `src/services/rsi/defect-registrar.test.ts`：12/12 通过（含 B-6 表驱动判据）
- `tests/self-upgrade/new20-regressions.test.ts`：9/9 通过（含 backlog 原子写、失败不撒谎两条）

---

## 轮 3 · `server/scripts/`

### 双清单
- **A-1（空转，P1）**：红名单已机械化渲染（`--strict` 在 FAIL/NO_TEST 时 exit 1），但 `test:acceptance` 链路里没有它。实测 `suites=77 · PASS=65 · FAIL=3 · NO_TEST=9`——9 个零断言套件对 CI 完全不可见。
- **A-2（空转，P1）**：S-3/S-4/S-5/G1/G2 五条修复的唯一运行时证据在 `server/tmp/probe-new20.ts`，vitest 不收集、CI 不执行。

### 三档改动
| 档位 | 文件 | 内容 |
|---|---|---|
| 增强 | `summarize-candidates.mjs` | 新增 `--write-baseline` / `--ratchet`：存量封顶，FAIL / NO_TEST 只许缩不许涨 |
| 增强 | `package.json` | `test:candidates:json` 追加 `&& node scripts/summarize-candidates.mjs --ratchet`；新增 `check:candidates-ratchet` / `check:candidates-baseline` |
| 增强 | `tests/self-upgrade/new20-regressions.test.ts`（新建） | 探针 11 条断言提升为 vitest 收集面内用例 |

**为什么不直接 `--strict`**：今天 `FAIL=3 / NO_TEST=9` 是存量，strict 会让闸从诞生起就红、结局是被关掉——与 `file-size-baseline.json` 同一教训。

**挂位诚实标注**：棘轮挂在 `test:candidates:json` 链尾（唯一产出 `cand-report.json` 的命令），**没有**进 `test:acceptance`——acceptance 不跑 candidates 套件，把不产数据的闸塞进去只会得到 exit 2。这是挂在数据产生点，不是面子位置。

### 验收
- `scripts/check-file-size.mjs`：1032 文件 / 1032 达标 / 0 越线
- `scripts/check-terminal-return-paths.mjs`：OK `{runLoop:5, finishWithFinalAnswer:2, executeToolRound:4, runTurn:2}`
- `tests/self-upgrade/file-size-ratchet.test.ts`：33/33 通过

---

## 轮 4 · `client/src/stores/` + `client/src/components/product/`

### 双清单
- **C-1（裸奔，P2）**：`OrchestrationPanel.applyReasoner` 在 provider/model 为空时 `setReasoner(null)`，把用户刚输入的 `rBaseUrl` / `rApiKey` **静默丢弃**——点了保存、密钥消失、界面无任何反馈。后端 schema 对「reasonerApiKey 无 provider」是 400，前端不能比后端更沉默。
- **C-2（空转，P3）**：`normalize()` 对 refine 槽保留 `apiKey`/`baseUrl`，`persist()` 也写进 sessionStorage，但 `withOrchestration` 只发送 reasoner 的这两个字段，后端 schema 也无 `refineApiKey`/`refineBaseUrl` → refine 的密钥是死数据路径（UI 无输入框，用户无法产生，故仅 P3）。

### 三档改动
| 档位 | 文件 | 内容 |
|---|---|---|
| 修复 | `OrchestrationPanel.tsx:47-52` | 新增 `saveError` 状态 |
| 修复 | `OrchestrationPanel.tsx:70-90` | `applyReasoner`：有 baseUrl/apiKey 但缺 provider/model → 拒绝保存并给出原因，不再静默丢弃 |
| 增强 | `OrchestrationPanel.tsx` | 保存按钮下方渲染 `role="alert"` 错误提示（`text-warning`，与既有告警色一致） |

**C-2 处置**：登记不修。理由——UI 无 refine 密钥输入框，用户无法产生该状态；修它要么删 `normalize` 的字段（会与共享 `SlotConfig` 类型冲突），要么给后端加 refine 自带密钥支持（超出本轮靶区）。留作后续轮次。

### 验收
- `tsc --noEmit`（client）：0 错误
- `vite build`：3101 modules transformed，exit 0
- `tests/orchestration-store.test.ts`：4/4 通过
- `tests/model-orchestration.test.ts`：10/10 通过

---

## 跨轮汇总对账表

| 编号 | 轮次 | 类型 | 三档处理 | 验收状态 |
|---|---|---|---|---|
| A-1 | 轮 3 | 空转 | 增强（棘轮 + 挂数据产生点） | 绿 |
| A-2 | 轮 3 | 空转 | 增强（探针 → vitest 收集面） | 绿 |
| A-3 | 轮 2 | 空转 | 精炼（委托单一实现） | 绿 |
| A-4 | 轮 1 | 空转 | 增强（`onMiss` → `slot:timeout-miss`） | 绿 |
| A-5 | 轮 2 | 空转 | 修复（删 delta 播报） | 绿 |
| B-1′ | 轮 2 | 裸奔 | 修复（原子替换） | 绿 |
| B-2 | 轮 2 | 裸奔 | 修复（失败返回 `[]`） | 绿 |
| B-3 | 轮 1 | 裸奔 | 修复（schema 声明 + SSRF 校验） | 绿 |
| B-4 | 轮 2 | 裸奔 | 增强（catch 留痕） | 绿 |
| B-5 | 轮 1 | 裸奔 | 增强（三元组配对 400） | 绿 |
| B-6 | 轮 2 | 裸奔 | 增强（纯函数 + 表驱动判据） | 绿 |
| C-1 | 轮 4 | 裸奔 | 修复（拒绝保存 + 可见原因） | 绿 |
| C-2 | 轮 4 | 空转 | **登记不修**（UI 无法产生，留后续轮） | 未处置 |

## 全量验收

| 项 | 结果 |
|---|---|
| `tsc --noEmit`（server） | 0 错误 |
| `tsc --noEmit`（client） | 0 错误 |
| `vite build`（client） | exit 0，3101 modules |
| `check-file-size.mjs` | 1032/1032 达标，0 越线 |
| `check-terminal-return-paths.mjs` | OK |
| server 判据合计 | 22 + 12 + 9 + 8 + 33 = 84 用例全绿 |
| client 判据合计 | 4 + 10 = 14 用例全绿 |

**UNEXEC（不冒充通过）**：全量 `test:acceptance`（3000+ 用例）本轮未跑，只跑受影响文件与静态闸；`npm run test:candidates:json` 因工具层禁止跑完整 vitest 未执行，棘轮逻辑仅由「缺报告时 exit 2」分支间接验证。
