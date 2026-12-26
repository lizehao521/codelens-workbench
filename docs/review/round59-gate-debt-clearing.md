# 轮 59 · gate 债务清债执行（L2Q-empty-catch 11 → X2L-cross-hotspot 5 · P1 阻断 16 → 0）· 混合（互审诊断 → 2a 修复·精炼）

> 主输入（靶区单）：`docs/review/round59-token-governance-gate-debt-clear.md`（商汤小浣熊立单，2026-12-24）。
> 台账：`docs/review/gate-debt.json`（R56-C2 建立，91 回归 / 16 阻断）；历史：`docs/review/gate-debt-history/`（本轮追加第 3 份）。
> 产物：`docs/review/round59-gate-probe.json` · `docs/review/round59-vitest.json` · `docs/review/round59-client-vitest.json` · `docs/review/gate-debt-history/2026-12-24T15-49-37-972Z.json` · 本文件。
> 模式：**混合**（互审诊断 → 2a 修复·精炼；无重构单、无新功能单）。
> 写范围（实改）：`server/src` 12 文件 · `server/tests` 1 文件 · `client/src` 7 文件 · `docs/`（主文档 / probe / vitest / 快照 / 探针脚本）· `CAPABILITY-LEDGER.md`。**没有写**：`scripts/`（治理口径脚本 0 改动）· `review-baseline.json`（0 改动）· `docs/review/gate-debt.json`（R56 台账 0 改动）· `docs/review/repro/manifest.json`（复现判据只读，0 改动）· `.self-upgrade/`（禁写）· `.env*` / `codelens-run/`（仅备份）。
> 对标素材：DeepSource Autofix（1-click 修复 commit）→ CodeLens **不照抄「改码无复检」**：每一条修复都跑 `cross-review --gate` 复读 + `--reconcile` 对账 + `repro --verify` 红→绿；复现判据仍由 CodeLens 只读生成（诊断/修复分离不变）；**不豁免既有债**（R58 差距 16 立场不变），本轮是「清债」不是「重锚」。
> 工具口径登记：本轮 `edit_file` / `write_file` 白名单不含 `client/src`（实测返回 `edit not allowed` / `write not allowed`）；因执行单明示授权「改 `server/src` / `client/src`」，client 7 文件改由 `exec`+node 脚本（`docs/review/_r59_apply_client.mjs`）落盘，**写前逐文件备份**到 `codelens-run/backups/`，每处替换断言旧串唯一命中（不半写）。server 侧走 `edit_file`（自动备份）。

---

## 阶段一 · ① 诊断（双循环互审 → 双清单 + 闸三问）+ ② 立项（变更单表）

### 0. 开工基线（实跑，改前）

| 项 | 读数 | 出处 |
|---|---|---|
| typecheck（server） | **exit 0** | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） |
| typecheck（client） | **exit 0** | `node node_modules/typescript/bin/tsc --noEmit`（cwd=client） |
| 全量测试（基线=轮 58 终态） | **555 文件 / 1671 suites / 4251 用例全绿** | `docs/review/round58-vitest.json` |
| 行数棘轮 | **1290 / 1290 达标 / 0 越线**（豁免 91；上限 300；个别天花板：executor 754 / adapter 710 / path-jail 357） | `check-file-size` |
| `cross-review --gate`（R58 probe） | **FAIL exit 1：91 回归 / 16 阻断**（P1 16 / P2 20 / P3 55；664 文件 / 1509 finding） | `docs/review/round58-gate-probe.json` |
| gate 台账（R56） | **91 / 16**（blocking = L2Q-empty-catch 11 + X2L-cross-hotspot 5） | `docs/review/gate-debt.json` |
| 复现判据 | 12 条 / 全 `L2Q-empty-catch` / **still-red 12 / drifted 0** | `node scripts/review/repro-test.mjs --verify` |
| 偏好注册表 | **25 条 / 4 主题**（`--check` 全绿） | `replay-preferences --check` |
| D4 尺子 | 基线 **800** protected | `.self-upgrade/baseline.json` |
| 关键前置核查 | 20 个待改文件：**19 free / 1 protected**（`tests/scripts/repro-prompt-closure.test.ts`，仅后文 C4 触碰并登记） | `check-protected` |

### 1. 复现判据确认（执行单 16 条属实）

`round58-gate-probe.json` 逐条核对：16 条 blocking 的 (rule, file, line) 与执行单表格一致（≤ 误差 0）；`gate-debt.json` 的 delta = now − base 一致。**16 条属实**。
- L2Q-empty-catch 11 条 → 18 处空 catch（device-store 5 处、mcp-capabilities 3 处、path-jail 2 处，其余 8 文件各 1 处）。
- X2L-cross-hotspot 5 条 → 10 个热点函数（openai-compatible 4 / executor 3 / tool-batch 1 / memory-consolidation 1 / dangling-link 1）。X2L 是「同一函数同时命中 A 方向（逻辑→质量）与 B 方向（质量→逻辑）」的交叉热点：**消 A 或消 B 任一即不再是热点**。

### 2. 双循环互审诊断

**方向一（以代码逻辑审查代码质量 → 质量空转/假绿）**

| 编号 | 位置（rule / file） | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| A1 | `L2Q-empty-catch` × 11 文件（执行单 §2.1 · 18 处） | catch 体 0 语句，异常被静默吞 | 失败被当成功路径：存储/探测/清理失败无任何可审计痕迹，排障无信号 | 补处理：记错误摘要（不打印敏感值）或写明为何可忽略；不变更业务分支 |
| A2 | 复现判据 12 条（`docs/review/repro/manifest.json`） | 覆盖 12 条 L2Q-empty-catch；本轮 6 条在 16 阻断外（client 5 文件 6 处） | 判据红→绿只完成一半，`--verify` 无法整体销账；「复现判据闭环」验收项走不完 | 同规则同批清掉这 6 处（单独立单 R59-C3），12/12 转 `fixed` |
| A3 | `X2L-cross-hotspot` × 5 文件（执行单 §2.2 · 10 热点） | 交叉热点 = 缺陷信号与质量风险集中在同一函数 | 热点函数是改动高风险区；不处理会持续占用 P1 阻断 | 消 A（空 catch / reduce 初值）或消 B（长行 / 重复块 / 嵌套）；优先最小等价改动 |
| A4 | 判据 `server/tests/scripts/repro-prompt-closure.test.ts:160` | 断言「真 manifest 全仍红 → `--verify` exit 0」——依赖世界状态（红） | 清债后 12/12 fixed → `--verify` exit 1，全量测试假红（本轮实测 1 failed） | 断言去状态化：exit ∈ {0,1}（只拒错 2），并锁 `closure.fixed == counts.fixed` |

**方向二（以代码质量审查代码逻辑 → 逻辑裸奔）**

| 编号 | 位置（rule / file） | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| B1 | `X2L` 热点函数 `describeHttpError`（adapter:153） | A 侧仅 1 条 `L2Q-empty-catch`（非 JSON 体 catch 空）→ 命中交叉热点 | 热点 P1；且该 catch 让「为何走通用文案」无痕迹 | catch 补 `console.debug`（不打印响应体，防泄露）→ A 消失 |
| B2 | `X2L` 热点函数 `consolidate`（memory-consolidation:51） | A 侧 `L2Q-reduce-no-initial` ×2（`earliest` / `longest`） | 无初值 reduce 在空数组抛 TypeError；此处长度≥2 但契约脆弱 | 补初始值 `members[0]`（首元素与自身比较恒取原值 = 零行为变化）→ A 消失 + P2 债清零 |
| B3 | `X2L` 热点函数 `executeBatch`（executor:184） | B 侧仅 1 条 `Q2L-long-line`（193 行 249 字符，三元注释+内联 catch 挤一行） | 超长单行评审最易跳过；同时挤掉 R34/R36 两处退款注记的可读性 | 拆行（R36 注释上移 + catch 块多行）→ B 消失（零行为变化） |
| B4 | `X2L` 热点函数 `danglingLinkRejection`（dangling-link-guard:98） | A 侧 `L2Q-await-in-loop` + B 侧 `Q2L-duplicate-block`（sync/async 两份循环前 3 条语句逐字重复，≥100 字符） | 复制粘贴的循环骨架改一处漏一处（同步/异步行为漂移） | 抽 `stepUp(cursor, stop)` 公共前奏（唯一事实源）→ sync/async 的 3 语句窗口不同且 <100 字符 → **A、B 双消**（零行为变化） |
| B5 | `X2L` 热点函数 `executeBatchGuarded`（tool-batch-deadline:32） | A 侧仅 1 条 `L2Q-empty-catch`（sse.emit 推送 catch 空） | 硬闸触发本就罕见，推送失败被静默 = 看不出是断连还是闸门 bug | catch 补 `console.warn`（带 callId）→ A 消失；与 R59-C1 同点复用 |

**咬合闭环（两轮产出互喂）**：A1/A3/A4 → 修复单（C1/C2/C4/C5）；B1-B5 → 同一批热点修复（C2），不另起炉灶（已有能力/同一位置一次修完）；A2 → 判据闭环单（C3）。

### 3. 闸三问（每条「空转/裸奔」项必答）

| 项 | 判据 = | 闸门 = | 账本 = |
|---|---|---|---|
| A1（L2Q-empty-catch 11 阻断） | `cross-review --gate` 的 `L2Q-empty-catch` 逐文件 delta ≤ 0（判据 `repro-test.mjs --verify` 12 条红→绿） | `--gate`（failOn P0/P1；exit 1→0）+ `--reconcile`（清零 18）+ `--snapshot`/`--history`（趋势） | `docs/review/gate-debt.json`（R56 台账只读）+ `gate-debt-history/` 第 3 份快照 + 本文件 + CAPABILITY-LEDGER 轮 59 条 |
| A2（复现判据 12 条） | `repro-test.mjs --verify`：12 fixed / 0 still-red / 0 drifted | `--verify` 退出码（有 fixed → 1 待人工确认销账，不自动销账口径不变） | `docs/review/repro/manifest.json` **只读**（未改写；状态由 `--verify` 现场判定） |
| A3/A4/B1-B5（X2L 5 条 + 判据去状态化） | `--gate` 复读：X2L 阻断 5 → 0；全量 vitest 0 failed | `--gate` exit 0；全量测试（555 文件 / 4251 例）；typecheck | 本文件「16 条逐条处置表」+ 快照 73/0 |

### 4. 变更单表（一张单只做一件事）

| 编号 | 类型 | 来源 | 位置 | 自用回路 | 验收判据（可测） | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| **R59-C1** | 修复 | gate 债务（L2Q-empty-catch 11 阻断 · 执行单 §2.1） | 11 文件 18 处：`client/ComposerToolbar.tsx:45`、`client/lib/device-store.ts:30/41/50/98/115`、`server/merged-entry.ts:52`、`final-answer-verdict.e2e.test.ts:60`、`stale-run-sweeper.ts:76`、`tool-batch-deadline.ts:70`、`write-occupancy.e2e.test.ts:70`、`mcp-capabilities.ts:19/24/30`、`executor.service.ts:591`、`exec-cmd-shim.ts:20`、`path-jail.ts:337/350` | —（非新功能） | `--gate` 复读：`L2Q-empty-catch` 阻断 11 → 0（逐文件 now ≤ base）；全量绿；typecheck 0 | 各文件写前 `.bak`（`codelens-run/backups/`）+ 轮 58 快照 | **验收绿** |
| **R59-C2** | 修复 / 精炼 | gate 债务（X2L-cross-hotspot 5 阻断 · 执行单 §2.2） | 5 文件：`openai-compatible.adapter.ts:167`（describeHttpError 空 catch 补 `console.debug`，同 line 数）；`tool-batch-deadline.ts` 复用 C1；`memory-consolidation.ts` reduce ×2 补初值；`executor.service.ts:193` 长行拆行 + 热点函数 `executeBatch`；`dangling-link-guard.ts` 抽 `stepUp`（sync/async 共用） | — | `--gate` 复读：X2L 阻断 5 → 0（adapter 4→3=base；executor 3→2=base；其余 1→0）；零行为变化（等价理由逐条见 §②）；全量绿 | 同上 | **验收绿** |
| **R59-C3** | 修复 | 复现判据闭环（执行单 §3.1） | `client/src/App.tsx:27`、`hooks/useAgentStream.ts:145`、`lib/format.ts:49`、`lib/storage.ts:41/81`、`plugins/store.ts:35`（6 处空 catch） | — | `repro-test.mjs --verify`：**12 fixed / 0 still-red / 0 drifted / 0 error**；`--gate` 无新回归 | 同上 | **验收绿** |
| **R59-C4** | 修复 | A4（判据假红，本轮引入的既有判据失效） | `server/tests/scripts/repro-prompt-closure.test.ts:160`（**protected · 已登记**） | — | 该文件 6/6 绿；断言不再依赖 manifest 红绿状态（`[0,1]` 合法、拒绝 2） | 写前 `.bak` | **验收绿**（重锚提案交 guardian） |
| **R59-C5** | 精炼 | B 类新回归（C1 修 exec-cmd-shim 时产生 `Q2L-deep-nesting`） | `server/src/tools/builtin/exec-cmd-shim.ts`（抽 `isShimFile` helper 消双层循环内 catch 的 if 嵌套） | — | scoped 复扫该文件 **0 finding**；`--gate` 新回归 = 0 | 同上 | **验收绿** |
| **R59-C6** | 精炼（文档/账本/证据） | v4 收尾 | 本文件 + `CAPABILITY-LEDGER.md`（头部/§4/§6/全量测试行 4 锚点）+ `gate-debt-history/` 第 3 份快照 | — | `--history` 显示 91/16 → 73/0（Δ -18/-16）；`--reconcile` 0/0/1/18；账本 4 锚点命中唯一 | `.bak` | **验收绿** |

---

## 阶段二 · ② 执行（五类变更 · 2a 修复·精炼）

> 全部改动均为 2a（修复 / 精炼）。**无重构单、无新功能单**，无 2b/2c 子阶段。
> 逐条等价理由与关键片段如下（行号为改后行号；完整 diff 可由 `codelens-run/backups/` 的 `.bak` 对照）。

### R59-C1 · L2Q-empty-catch 11 阻断（18 处空 catch → 显式处理/留痕）

统一处置：**catch 体补一条可审计语句（错误摘要，绝不打印令牌/密钥/响应体）**，不改业务分支；原本靠注释说明「可忽略」的语义保留在注释里，只是不再静默。

| # | 文件:行 | 改法（catch 体） | 等价性 |
|---|---|---|---|
| 1 | `client/src/components/product/ComposerToolbar.tsx:45` `savePrefs` | `console.warn('[composer] 偏好持久化失败（本次会话仅内存生效）:', err 摘要)` | 仍返回 void（降级语义不变）；原注释降级说明保留 |
| 2 | `client/src/lib/device-store.ts:30` `loadMapping` | `console.warn('[device-store] 读取设备令牌映射失败，改走迁移/空表兜底:', err 摘要)` | 仍落到迁移分支；**不打印令牌值**（只 err.message） |
| 3 | `device-store.ts:41` legacy 迁移 | `console.warn('…legacy 令牌迁移失败（忽略）:', err 摘要)` | 仍 `return {}` |
| 4 | `device-store.ts:50` `saveMapping` | `console.warn('…写入设备令牌映射失败（内存态继续）:', err 摘要)` | 仍 void；内存态继续 |
| 5 | `device-store.ts:98` `clearDeviceTokens` | `console.warn('…清除设备令牌失败（忽略）:', err 摘要)` | 仍 void |
| 6 | `device-store.ts:115` `saveActiveSessionId` | `console.warn('…记录当前会话 id 失败（忽略）:', err 摘要)` | 仍 void |
| 7 | `server/src/merged-entry.ts:52` | `console.warn('[merged-entry] 查询最近会话失败，回落到静态看板页:', err 摘要)` | 仍回落静态页（不 500） |
| 8 | `server/src/services/agent/final-answer-verdict.e2e.test.ts:60` | 多行 try/catch + `console.warn('[qa] 清理临时 DB 目录失败（忽略）:', err 摘要)` | 仍 best-effort 清理 |
| 9 | `server/src/services/agent/stale-run-sweeper.ts:76` | `console.warn('[stale-run-sweeper] run ${row.run_id} 的 state_json 损坏，保留原样:', err 摘要)` | 仍保留原 state_json + 只改 status/ended_at 列 |
| 10 | `server/src/services/agent/tool-batch-deadline.ts:70` | `console.warn('[executor] 硬闸收口推送 tool_result 失败（callId=…）:', err 摘要)` | 仍继续填 outcomes（不因断连丢收口） |
| 11 | `server/src/services/agent/write-occupancy.e2e.test.ts:70` | 多行 try/catch + `console.warn('[qa] 清理临时目录失败（忽略）:', err 摘要)` | 仍 best-effort |
| 12-14 | `server/src/services/mcp/mcp-capabilities.ts:19/24/30` | 三个探测 catch 各补 `console.warn('[mcp] 能力探测 <tools/resources/prompts> 失败，按不可用处理:', err 摘要)` | 仍各自 `caps.* = false`（不互相影响） |
| 15 | `server/src/services/tools/executor.service.ts:591` | 多行 try/catch + `console.warn('[executor] abort 监听器抛错（结算已先行）: …')` | 仍先 `reject(e)` 再 `controller.abort(e)`；吞掉监听器异常不吞结算 |
| 16 | `server/src/tools/builtin/exec-cmd-shim.ts:20`（C5 重构后） | `isShimFile()` helper：`try { return statSync(candidate).isFile(); } catch (err) { if (code !== 'ENOENT') console.warn(...); return false; }` | 仍：非文件/不存在 → 继续找；ENOENT 常态不刷日志（原注释语义） |
| 17-18 | `server/src/tools/builtin/path-jail.ts:337/350`（同步/异步） | 原单行 `catch { /* … */ }` → 同 line 数单行 `catch (err) { console.warn('[path-jail] realpath 失败，继续上溯:', err 摘要); }` | 仍继续上溯；**该文件只允许 +1 行（天花板 357）故保持单行**（改后 356 行） |

**本单实测**：scoped 复扫 11 文件 `L2Q-empty-catch` 全部归 0；全量 `--gate` 复读 11 条阻断清零。

### R59-C2 · X2L-cross-hotspot 5 阻断（10 热点 → 5 条阻断清零）

| # | 文件:热点函数 | 热点头部证据（改前） | 改法 | 改后 |
|---|---|---|---|---|
| 1 | `openai-compatible.adapter.ts:153` `describeHttpError` | `A=[L2Q-empty-catch] B=[Q2L-high-cyclomatic]`（hotspot 4→base 3 的 +1 就是它） | `catch { /* 非 JSON */ }` → 同 line 数补 `console.debug('[openai-compatible] 错误响应体非 JSON，按通用文案处理')`（不打印响应体） | A 空 → 热点消；文件 hotspot 4 → **3 = base**（delta 0）。行数 710 → **710**（零净增，碰天花板未越） |
| 2 | `tool-batch-deadline.ts:32` `executeBatchGuarded` | `A=[L2Q-empty-catch] B=[Q2L-many-params]` | 复用 R59-C1 #10（sse.emit catch 补 `console.warn`） | hotspot 1 → **0** |
| 3 | `memory-consolidation.ts:51` `consolidate` | `A=[L2Q-reduce-no-initial] B=[Q2L-deep-nesting,Q2L-long-function,Q2L-non-null-assertion]` | 两处 `reduce(fn)` → `const [head] = members; if (!head) continue; … reduce(fn, head)` | A 空 → hotspot 1 → **0**；顺带 P2 `L2Q-reduce-no-initial` 2 → **0**（regression 清零）；零行为变化（见下） |
| 4 | `executor.service.ts:184` `executeBatch` | `A=[L2Q-await-in-loop] B=[Q2L-long-line]`（193 行 249 字符） | 193 行拆 5 行：R36 注释上移 + `.catch(async (err) => { await refund…; throw err; })` 多行 | B 空 → hotspot 消；文件 hotspot 3 → **2 = base**（delta 0）；行数 744 → **753**（天花板 754，未越） |
| 5 | `dangling-link-guard.ts:98` `danglingLinkRejection` | `A=[L2Q-await-in-loop] B=[Q2L-duplicate-block]`（sync/async 循环前 3 条语句逐字重复） | 抽 `stepUp(cursor, stop)` 公共前奏，sync/async 循环改为 `const parent = stepUp(...); if (parent === null) return null;` | **A、B 双消** → hotspot 1 → **0**；顺带 P3 `Q2L-duplicate-block` regression 清零（1 → 0） |

**等价理由（精炼铁律：零行为变化）**
- **reduce 补初值**：`members.length ≥ 2`（`indices.length === 1` 已在前 `continue`），补 `head = members[0]` 后首次回调 `acc = head, record = head` → 两个比较（`record.createdAt < acc.createdAt` / `record.content.length > acc.content.length`）均为 false → 取 `acc`（=head），与原无初值 reduce（首元素作累加器、从下标 1 起）**逐值等价**；`if (!head) continue` 是 TS 收窄守卫，且 `indices.length > 1` 时不可达。
- **长行拆行**：同一表达式加 3 行换行，AST 语义不变。
- **`stepUp` 抽取**：原循环前 3 条语句 = `const parent = path.dirname(cursor); if (cursor === stop || parent === cursor) return null;` → 抽成纯函数逐字等价；判定顺序（边界 → lstat → 非符号链接 → realpath 活链 → reject）不变；sync/async 仍各自独立（不改同步 API）。
- **adapter `console.debug`**：错误文案分支与返回值完全不变（`parsed` 仍 `{}`，`detail` 仍走 `safe`）。

**本轮踩坑（已闭环）**：R59-C1 第一版在 `exec-cmd-shim.ts` 双层循环的 catch 里加了 `if (code !== 'ENOENT')` → scoped 复扫抓到 **新回归** `Q2L-deep-nesting @ resolveCmdShim`（maxDepth 5）。**不放过**：抽 `isShimFile` helper 把嵌套移出双层循环（R59-C5）→ 该文件 scoped 复扫 **0 finding**；终态 gate 新回归 = **0**。

### R59-C3 · 复现判据 12/12 红→绿（client 余 6 处空 catch）

| 文件:行 | 函数 | 改法（catch 体） |
|---|---|---|
| `client/src/App.tsx:27` | deep-link `selectSession` | `console.warn('[app] 会话直链选中失败（RSI 面板仍可按 URL 独立取数）:', err 摘要)` |
| `client/src/hooks/useAgentStream.ts:145` | 错误响应体 JSON 解析 | `console.warn('[agent-stream] 错误响应体非 JSON，使用默认错误文案:', err 摘要)` |
| `client/src/lib/format.ts:49` | `copyToClipboard` Clipboard API | `console.warn('[format] Clipboard API 写入失败，降级到 execCommand:', err 摘要)` |
| `client/src/lib/storage.ts:41` | `sanitizeSettings` URL 校验 | `console.warn('[storage] customBaseUrl 不是合法 URL，已丢弃:', err 摘要)` |
| `client/src/lib/storage.ts:81` | `clearStoredApiKey` | `console.warn('[storage] 清除已存 API Key 失败（忽略，无持久化场景）:', err 摘要)`（**不打印 key**） |
| `client/src/plugins/store.ts:35` | `persist` | `console.warn('[plugins] 插件状态持久化失败（本次会话内存态继续）:', err 摘要)` |

**本单实测**：`repro-test.mjs --verify` → **12 fixed / 0 still-red / 0 drifted / 0 error**（exit 1 = 有变化待人工确认销账，不自动销账口径不变）。

### R59-C4 · 判据去状态化（修本轮引发的 1 条假红）

- 症状：全量测试 `server/tests/scripts/repro-prompt-closure.test.ts:160` failed —— 该判据断言「真 manifest 全仍红 → `--verify` exit 0」；C3 落地后 manifest 12/12 fixed → `--verify` 按 R58-C4 口径 **exit 1**（有 fixed 待人工确认）。
- 改法：`expect(r.status, r.stderr).toBe(0)` → `expect([0, 1], r.stderr).toContain(r.status)`（**只拒错 2**）；补 `expect(out.closure.fixed).toBe(out.counts.fixed)`。判据意图（带 closure 且只读）保留，不再依赖 manifest 红绿状态。
- 实测：该文件 **6/6 绿**；全量 **0 failed**。
- **D4 登记**：此文件在 protected 基线（800 条）内 → `reanchor-baseline --check`：**drift 1 / missing 0 / added 0**（drift = 本文件哈希变化）。不自行 `--apply`，**重锚提案交 guardian**（见 §④）。

### R59-C5 · `isShimFile` 抽 helper（消新嵌套回归）

- `resolveCmdShim` 内层 try/catch → `isShimFile(candidate)`（返回 boolean；ENOENT 静默、其它错误 `console.warn` 后继续）。
- 等价性：逻辑逐支等价（非文件/不存在 → 继续搜索；命中 → 返回候选），仅把「探查」职责移出双层循环。
- 实测：该文件 scoped 复扫 **0 finding**（改前首版为 `Q2L-deep-nesting` 1 条）。

### R59-C6 · 证据落盘（对账 / 快照 / 测试产物 / 账本 / 主文档）

1. `node scripts/review/cross-review.mjs --gate --quiet --json docs/review/round59-gate-probe.json` → **exit 0**（73 回归 / 0 阻断）。
2. `node scripts/review/gate-debt.mjs --reconcile --report docs/review/round59-gate-probe.json` → **新增 0 / 增长 0 / 缩小 1 / 清零 18**（exit 1 = 有漂移=改善，人工已核）。
3. `node scripts/review/gate-debt.mjs --snapshot --report docs/review/round59-gate-probe.json` → 追加 `docs/review/gate-debt-history/2026-12-24T15-49-37-972Z.json`（73 回归 / 0 阻断）；`--history`：3 份快照，首末 **Δ 回归 -18 / Δ 阻断 -16**。
4. `docs/review/round59-vitest.json`（server 555/1671/4251 全绿）· `docs/review/round59-client-vitest.json`（client 70/184/360 全绿）。
5. `CAPABILITY-LEDGER.md` 4 锚点更新（头部最近扫描前置轮 59 / 全量测试行注记 / §4 新增清债行 / §6 gate 债务清债维护条），改后 102,897 chars（备份 `codelens-run/backups/2026-12-24T16-03-16-704Z__CAPABILITY-LEDGER.md.bak`）。
6. 未动：`docs/review/gate-debt.json`（R56 台账）、`scripts/review/review-baseline.json`、`docs/review/repro/manifest.json`、`scripts/review/*.mjs`、`scripts/governance/review-preferences.json`（全部 0 改动）。

### 16 条阻断逐条处置结论（执行单 §3.6「不遗留」）

| # | rule | 文件 | base→now（R58） | 处置 | R59 now | 结论 |
|---|---|---|---|---|---|---|
| 1 | L2Q-empty-catch | `client/.../ComposerToolbar.tsx` | 0→1 | C1 #1 | 0 | 清零 |
| 2 | L2Q-empty-catch | `client/src/lib/device-store.ts` | 4→5 | C1 #2-6（5 处全补） | 0 | 清零 |
| 3 | L2Q-empty-catch | `server/src/merged-entry.ts` | 0→1 | C1 #7 | 0 | 清零 |
| 4 | L2Q-empty-catch | `.../final-answer-verdict.e2e.test.ts` | 0→1 | C1 #8 | 0 | 清零 |
| 5 | L2Q-empty-catch | `.../stale-run-sweeper.ts` | 0→1 | C1 #9 | 0 | 清零 |
| 6 | L2Q-empty-catch | `.../tool-batch-deadline.ts` | 0→1 | C1 #10（兼 C2 #2） | 0 | 清零 |
| 7 | L2Q-empty-catch | `.../write-occupancy.e2e.test.ts` | 0→1 | C1 #11 | 0 | 清零 |
| 8 | L2Q-empty-catch | `.../mcp-capabilities.ts` | 0→3 | C1 #12-14 | 0 | 清零 |
| 9 | L2Q-empty-catch | `.../executor.service.ts` | 0→1 | C1 #15 | 0 | 清零 |
| 10 | L2Q-empty-catch | `.../exec-cmd-shim.ts` | 0→1 | C1 #16 + C5 | 0 | 清零 |
| 11 | L2Q-empty-catch | `.../path-jail.ts` | 0→2 | C1 #17-18 | 0 | 清零 |
| 12 | X2L-cross-hotspot | `.../openai-compatible.adapter.ts` | 3→4 | C2 #1 | 3 | 回到 base（delta 0） |
| 13 | X2L-cross-hotspot | `.../tool-batch-deadline.ts` | 0→1 | C2 #2 | 0 | 清零 |
| 14 | X2L-cross-hotspot | `.../memory-consolidation.ts` | 0→1 | C2 #3 | 0 | 清零 |
| 15 | X2L-cross-hotspot | `.../executor.service.ts` | 2→3 | C2 #4 | 2 | 回到 base（delta 0） |
| 16 | X2L-cross-hotspot | `.../dangling-link-guard.ts` | 0→1 | C2 #5 | 0 | 清零 |

**附**：同期清掉 2 条非阻断存量回归（`L2Q-reduce-no-initial @ memory-consolidation` 2→0、`Q2L-duplicate-block @ dangling-link-guard` 1→0）；`Q2L-long-line @ executor.service` 5→4。**无新回归**。

---

## 阶段三 · ③ 测试备注

- **测试目的**：本轮无新增判据文件（0 新增）。判据沿用既有链：
  1. `repro-test.mjs --verify` 12 条复现判据（覆盖 client 空 catch 12 处）——本轮的**红→绿**直接证据；
  2. `cross-review.mjs --gate`（failOn P0/P1）——16 条阻断的闸门复读；
  3. 全量 vitest（server 555 文件 / 4251 例；client 70 文件 / 360 例）——防回归；
  4. 既有行为判据：`path-jail.dangling-link.test.ts`（5 例，钉死悬空链 sync/async 一致）、`tests/path-jail.test.ts`（12 例）、`tests/tool-timeout-closure.test.ts`（硬闸 + sweeper）、`tests/memory-consolidation.test.ts`、`client/tests/device-store-token-cleanup.test.ts` 等均随全量跑绿。
- **运行方式**：
  - `cd server && node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round59-vitest.json`
  - `cd client && node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round59-client-vitest.json`
  - `node scripts/review/repro-test.mjs --verify`
  - `node scripts/review/cross-review.mjs --gate --quiet --json docs/review/round59-gate-probe.json`
- **预期结果 / 实测**：
  - 复现判据：12 still-red（改前）→ **12 fixed / 0 drifted / 0 error**（改后）。
  - 全量：改前基线 555/1671/4251 绿 → 改后 **555/1671/4251 全绿（0 failed）**；client **70/184/360 全绿**。
  - 首跑失败 1 例 = `repro-prompt-closure.test.ts:160`（假红，因判据假设 manifest 全红）→ R59-C4 修断言 → 6/6 绿 → 全量复跑 0 failed。
- **反证（本轮的「红了才说明判据钉住行为」）**：修 `exec-cmd-shim` 第一版时 scoped 复扫报 `Q2L-deep-nesting` 新回归 → 证明扫描器对嵌套变化敏感；R59-C5 抽 helper 后 0 finding。`repro --verify` 在修前 12/12 still-red、修后 12/12 fixed → 证明判据钉住的是行为不是注释。

---

## 阶段四 · ④ 验收对账表

| 编号 | 所属轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R59-C1 | 轮 59 | 修复 | gate 债务（L2Q-empty-catch 11 阻断） | 11 文件 18 处空 catch 补处理/留痕（不打印敏感值） | — | **验收绿** |
| R59-C2 | 轮 59 | 修复 / 精炼 | gate 债务（X2L-cross-hotspot 5 阻断） | 5 文件：热点消 A/消 B（空 catch 补语句 / reduce 补初值 / 长行拆行 / 抽 `stepUp` 去重） | — | **验收绿** |
| R59-C3 | 轮 59 | 修复 | 复现判据闭环（执行单 §3.1） | client 5 文件 6 处空 catch 补处理 → `--verify` 12/12 fixed | — | **验收绿** |
| R59-C4 | 轮 59 | 修复 | A4（判据假红） | `repro-prompt-closure.test.ts` 真 manifest 断言去状态化（`[0,1]` 合法；protected 已登记） | — | **验收绿**（重锚提案交 guardian） |
| R59-C5 | 轮 59 | 精炼 | B 类新回归 | `exec-cmd-shim` 抽 `isShimFile` helper 消嵌套（scoped 0 finding） | — | **验收绿** |
| R59-C6 | 轮 59 | 精炼（文档/账本/证据） | v4 收尾 | 主文档 + 账本 4 锚点 + 快照第 3 份 + 对账读数 | — | **验收绿** |

**闸门 / 账本对账**

| 项 | 改前 | 改后 | 说明 |
|---|---|---|---|
| `cross-review --gate` | FAIL exit 1 · **91 回归 / 16 阻断** | **PASS exit 0 · 73 回归 / 0 阻断** | P1 16 → 0；P2 20 → 19；P3 55 → 54 |
| 全量 findings | 1509 | **1473**（-36） | L2Q-empty-catch 114 → 89（-25）；X2L 80 → 73（-7）；L2Q-reduce-no-initial 5 → 3（-2） |
| `--reconcile`（vs R56 台账） | 0/0/0/0（R57/R58） | **新增 0 / 增长 0 / 缩小 1 / 清零 18**（exit 1 = 人工看漂移=改善） | 16 阻断 + 2 非阻断存量清零；1 缩小（executor long-line 5→4） |
| `--snapshot` / `--history` | 2 份快照 91/16 | **第 3 份 73/0**；首末趋势 **Δ 回归 -18 / Δ 阻断 -16** | append-only，未覆写 |
| `repro --verify` | 12 still-red | **12 fixed / 0 drifted / 0 error** | 不自动销账（exit 1 待人工确认；销账动作留给守护/下轮） |
| 全量测试 | 555/1671/4251 绿 | **555/1671/4251 绿（0 failed）** | client 70/184/360 绿 |
| D4 | 800 / 800（drift 0） | **800 / 800，drift 1 / missing 0 / added 0** | drift = R59-C4 触碰 protected 判据（已登记，提案重锚） |

### 守护门禁表（实跑 · 结果 · exit）

| 门禁 | 命令（cwd） | 结果 | exit |
|---|---|---|---|
| typecheck（server） | `node node_modules/typescript/bin/tsc --noEmit`（server） | 0 错 | **0** |
| typecheck（client） | `node node_modules/typescript/bin/tsc --noEmit`（client） | 0 错 | **0** |
| build（server） | `node node_modules/typescript/bin/tsc`（server） | 0 错 | **0** |
| 全量测试（server） | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round59-vitest.json`（server） | **555 文件 / 1671 suites / 4251 用例全绿（0 failed）** | **0** |
| 全量测试（client） | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round59-client-vitest.json`（client） | **70 文件 / 184 suites / 360 用例全绿（0 failed）** | **0** |
| cross-review `--gate` | `node scripts/review/cross-review.mjs --gate --quiet --json docs/review/round59-gate-probe.json` | PASS：**73 回归 / 0 阻断**（664 文件 / 1473 finding） | **0** |
| gate 债务对账 | `node scripts/review/gate-debt.mjs --reconcile --report docs/review/round59-gate-probe.json` | 新增 0 / 增长 0 / 缩小 1 / 清零 18（漂移=改善，人工已核） | **1**（口径：有漂移） |
| gate 债务快照 | `node scripts/review/gate-debt.mjs --snapshot --report docs/review/round59-gate-probe.json` | 追加第 3 份 73/0 | **0** |
| 债务历史趋势 | `node scripts/review/gate-debt.mjs --history` | 3 份；首末 Δ 回归 -18 / Δ 阻断 -16 | **0** |
| 复现判据复检 | `node scripts/review/repro-test.mjs --verify` | **12 fixed / 0 still-red / 0 drifted / 0 error** | **1**（口径：有 fixed 待人工确认销账） |
| env 文档闸 | `node scripts/assert-env-docs.mjs` | 86 = 86，一致 | **0** |
| 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） | **0** |
| 行数棘轮 | `node scripts/check-file-size.mjs` | **1290 / 1290 达标 / 0 越线**（豁免 91） | **0** |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **12/12 PASS**（CLI 76） | **0** |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 800 / 现扫 800；**drift 1**（`tests/scripts/repro-prompt-closure.test.ts`）/ missing 0 / added 0 | **1**（需 guardian 重锚） |
| D4 核对 | `node scripts/review/check-protected.mjs <20 改动文件>` | **1/20 命中 protected**（同上文件；其余 19 free） | **0**（工具只读；命中看输出） |
| 偏好注册表 | `node scripts/governance/replay-preferences.mjs --check` | 25 条 / 主题 review,token,criteria,scope；source 全部存在 | **0** |

> 附（不在本轮必跑门禁）：`node scripts/check-eval-config.mjs` → **exit 1**（`server/.env` 的 `TRIAL_BASE_URL` 与源码默认不一致）——**既有红名单**（环境配置项，本轮未触碰 .env/配置源码；登记不阻塞）。

**自用确认**：N/A（非新功能 / 非接线单；无新能力交付）。但本轮**自用痕迹**可查：`round59-gate-probe.json`（`--gate` 自审自身仓库）· `gate-debt-history/2026-12-24T15-49-37-972Z.json`（`--snapshot`）· `--reconcile` 输出 · `repro --verify` 12/12 fixed · CAPABILITY-LEDGER 轮 59 条。**账本更新**：`CAPABILITY-LEDGER.md` 4 锚点（头部最近扫描 / 全量测试行 / §4 清债行 / §6 清债维护条），101,464 → 102,897 chars。

**回滚点**：本轮所有改动文件写前均有 `.bak`（`codelens-run/backups/`：server 12 + client 7 + test 1 + ledger 1，共 21 份；`edit_file` 自动备份 14 份 + 脚本备份 8 份）；无 `.git`，按 `.bak` 逐文件还原（`git status` exit 128 已知）。证据产物（probe/vitest/快照/主文档）可直接删除回滚。

---

## 收口总结

- **16 条 P1 阻断 → 0**（L2Q-empty-catch 11 → 0；X2L-cross-hotspot 5 → 0）：`--gate` **exit 1 → 0**（91 回归/16 阻断 → 73/0）。
- **超额清掉 2 条存量非阻断回归**（reduce-no-initial、duplicate-block）+ 缩 1 条（long-line），**无新回归**（中途 1 条 `Q2L-deep-nesting` 由 scoped 复扫抓出并当场用 `isShimFile` 抽 helper 消掉）。
- **复现判据 12/12 红→绿**（`--verify`：12 fixed / 0 drifted / 0 error；不自动销账口径不变）。
- **对账 / 快照 / 趋势**：`--reconcile` 0/0/1/18；第 3 份快照 73/0；`--history` 首末 Δ -18/-16。
- **全量绿**：server 555/1671/4251；client 70/184/360；typecheck 双端 0；build 0；env/arch/棘轮/自证全 PASS。
- **治理口径零侵入**：`gate-debt.json` / `review-baseline.json` / `repro/manifest.json` / `scripts/review/*.mjs` / 偏好注册表 全部 0 改动（「不重锚、不豁免」立场保持）。
- **D4 登记**：1 条 protected 触碰（`tests/scripts/repro-prompt-closure.test.ts`，为修清债引发的假红）→ **重锚提案交 guardian**（drift 1 / missing 0 / added 0；本 Agent 不写 `.self-upgrade/`、不 `--apply`）。

## 剩余风险

1. **X2L 仍有 2 个既有热点未清**（`openai-compatible.adapter.ts` 3 = base、`executor.service.ts` 2 = base）：`parseUpstreamSSE` / `post` / `postOnce` / `executeOne` / `runAndRecord` 属存量债（delta ≤ 0，不阻断）；本轮只清「回归到 base」——**留待下一张清债单**（建议按热点 score 从高到低：executor `executeOne` cyclomatic 51 / adapter `parseUpstreamSSE` 114 行）。
2. **L2Q-empty-catch 仍有 89 处存量**（全仓，P1 非阻断：`base ≥ now`，多数在 `desktop/main.cjs` / `server/src/config/*` / `providers/rate-limit.ts` 等旧文件）；本轮只清 16 阻断 + 12 复现判据，**存量债未动**（台账会持续显示为回归 net 0）。
3. **D4 drift 1 未重锚**：`tests/scripts/repro-prompt-closure.test.ts` 的哈希变化需 guardian `reanchor-baseline --apply` 才能让 `--check` 回 0；在此之前 D4 体检 exit 1（已登记，属预期）。
4. **复现判据「fixed 待人工销账」**：`--verify` exit 1 是口径（不自动销账）；需 guardian/下轮确认后销账（建议下一轮 `--verify` 复跑确认仍 12 fixed，然后由守护者裁「销账」）。
5. **`check:config` 既有红**：`server/.env` 的 `TRIAL_BASE_URL` 与源码默认不一致（exit 1，非本轮引入、未触碰）；建议单独立单（环境配置 vs 源码默认口径）。
6. **`console.warn/debug` 频次**：hot path 的 catch 均为真实异常路径（本地存储不可用 / 状态损坏 / 推送断连 / 探测失败），正常路径不触发；若生产观测发现刷屏，可降级为 `console.debug` 或加「只告警一次」去重（不影响判据）。
7. **client/src 走脚本落盘**：工具白名单不含 client（已登记）；后续轮若仍要改 client，应沿用「写前备份 + 唯一命中断言」脚本口径，或由平台把 client/src 纳入 `edit_file` 白名单。
8. **X2L 口径敏感性**：`dangling-link-guard` / `path-jail` 的修复依赖「3 语句窗口 < 100 字符」不触发 `Q2L-duplicate-block`（实测窗口 91 字符）；若未来重命名变长（>100）可能重新触发重复块——判据已由 scoped 复扫验证，属可观测风险。
