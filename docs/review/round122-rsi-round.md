# 轮 122 · 自主 RSI 处理上一轮遗留（backlog 择优）· 收尾重跑第 1/3 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

本轮闭环完成。以下为收口正文。

---

# 轮 122 收口正文 · 自主 RSI（backlog 择优）· 20 轮任务第 19/20 轮

## ① 自主 RSI 择优声明

**选中的单**：`mcp-config-absolute-path-drift` —— `server/self-upgrade/backlog.json` 中**唯一 open 且 agentActionable** 的条目（38 条：done 28 / dropped-by-user 3 / resolved-by-codelens 4 / adopted-as-template 1 / resolved-by-convention 1 / **open 1**）。

**择优理由**（影响面 × 风险 × 依赖）：
- **影响面最大**：MCP 连接器是 CodeLens 自己的工具面（知识库检索），跨环境（Windows 开发机 / Linux 沙箱 / 桌面打包）**必断**，2026-12-17 与 12-18 两次实测 `connected=0`，属 §2「自用回路断掉」级别。
- **风险最高**：spawn 失败是**静默**的（`connectEnabledServers` 只 warn，能力面板恒显「已配置 N / 健康 0」）—— 典型 §18「裸奔」：没闸、没账本、没告警。
- **依赖为零**：无前置阻塞，可独立红→绿验收。
- 纯核查类本轮无可做单；全量回归 57 条既有红均为环境类，按基线豁免登记，不立新单。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 闸三问 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| R122-C1 | 增强 | backlog `mcp-config-absolute-path-drift` | 新增 `server/src/services/mcp/mcp-path-discipline.ts`；接线 `mcp-manager.service.ts`；新增 `server/tests/mcp-path-discipline.test.ts` | 6 条判据（相对 args 解析 / 绝对 args 原样 / 换 cwd 幂等 / env 相对路径解析 / 非路径 env 不误改 / 显式 cwd 优先）+ 破坏夹具 4 变异体 | 判据=6 条单测 + 破坏夹具；闸门=spawn 前统一 `resolveServerEntryPaths`；账本=本记录 + 对账表（`CAPABILITY-LEDGER.md` 在白名单外，由记录方合并） | 单文件新增 + 一处接线，`git revert d1cda83` 即回滚 | **验收绿** |

**分类判定**：补既有路径的缺口（spawn 时相对路径无解析纪律）→ **增强**，非新功能（不新增外部可观察端点/工具/页面）。

## ③ 逐单红→绿读数

**R122-C1 · 增强 · 来源 backlog `mcp-config-absolute-path-drift`**

① **判据/红**：新建 `server/tests/mcp-path-discipline.test.ts`（6 条），import 尚不存在的模块。读数：`vitest run --root server tests/mcp-path-discipline.test.ts` → **exit 1，1 failed suite，`Cannot find module '../src/services/mcp/mcp-path-discipline.js'`，no tests**。

② **实现到绿**：`resolveServerEntryPaths(entry, baseCwd)` 纯函数（cwd 显式优先→否则进程 cwd；args 相对→按 cwd 解析、绝对原样；env 只解析「像路径」的值，URL/开关/数字不碰；返回新对象不改入参）；`mcp-manager.service.ts` spawn 前改走该函数（command/args、env 合并、cwd 三处 + import）。读数：**6 passed / 0 failed，exit 0**。

③ **自用验用**（内部增强 → 基线对照 + 调用方回归）：
- 调用方回归 `mcp-connector` / `mcp-command` / `mcp-heartbeat-config`：**51 passed / 0 failed，exit 0**（改前 = 改后）。
- 自用探针 `_r122_dogfood.mjs`（用**真实** `server/config/mcp-servers.json`）：`args = ["mcp-servers/codelens-knowledge-mcp.cjs"]`（相对），解析后 `C:\...\server\mcp-servers\codelens-knowledge-mcp.cjs` **exists=true**；`absolutePathsInConfig = []`；接线两问 importsResolver/callsResolver 均 true → **PASS**。
- 破坏夹具 `_r122_mutation_probe.mjs`：M1 不解析 args / M3 不解析 env / M4 env 全解析 / M5 忽略显式 cwd → **4/4 KILLED**。

**等价变异体说明（§18.1 铁律）**：原设计 M2（`path.isAbsolute(arg) ? arg : path.resolve(cwd, arg)` → `path.resolve(cwd, arg)`）**无法被任何行为断言打红** —— Node 里 `path.resolve(cwd, absPath) === absPath`，两实现行为等价，属**等价变异体**而非判据洞；已在夹具文件头与测试注释显式记录，并保留「换 cwd 幂等」这条对外语义断言（钉住「换环境不漂移」本身，不承担打红 M2 的职责）。

④ **对账/账本/提交**：状态 = **验收绿**；提交 `d1cda83`（10 文件精确路径，无既有脏文件被携带）；账本 = 本记录 + 对账表。

## ④ 判据塔验收（§18 · L0–L3 三态）

| 层 | 三态 | 说明 |
|---|---|---|
| **L0** 机械判据 | **pass** | 6 条单测全绿（纯函数同证据同判决）；typecheck exit 0；破坏夹具 4/4 KILLED 证明判据不是装饰 |
| **L1** 结构化/过程层 | **pass** | 四步齐全：判据/红 → 实现到绿 → 自用验用 → 对账；红→绿读数有机器可读产出（vitest exit 码 + 探针 JSON） |
| **L2** 语义层 | **unexec** | 无 L2 评估器（`assessor_not_wired`）；按 §18.2 **UNEXEC ≠ PASS**，不计入覆盖率分子，也不替 L0/L1 签字 |
| **L3** 对抗层 | **unexec** | 无独立红队接线（`assessor_not_wired`）；本轮以**破坏夹具**作为 L0 层对抗性证据，不冒充 L3 判决 |

**覆盖率口径**：分母只算 `available === true` 的层 = **L0、L1（2 层）**；L2/L3 不可用，**不进分母**。available 层 2/2 均 pass → 覆盖率 2/2 = 1.0；无 fail → **RunVerdict = pass**（非 inconclusive）。
**基线豁免**：57 条既有红与本轮无关；本轮**引入新红 = 0**（MCP 相关失败 0 条，新测通过）。

## ⑤ 全量回归结果

| 门 | 命令 | 读数 |
|---|---|---|
| typecheck | `node server/node_modules/typescript/bin/tsc --noEmit -p server/tsconfig.json` | **exit 0**（改前改后均绿） |
| 本轮靶区 | `vitest run --root server tests/mcp-path-discipline.test.ts` | **6 passed / 0 failed，exit 0** |
| 调用方回归 | `vitest run --root server tests/mcp-{connector,command,heartbeat-config}.test.ts` | **51 passed / 0 failed，exit 0** |
| 全量（server） | `vitest run --root server --reporter=json` | 4607 tests：**4537 passed / 57 failed / 13 pending**；1810 suites / 62 failed suites；**exit 1（既有红）** |

**本轮引入新红：0**（对照探针 `_r122_check_new.mjs`：mcp 相关失败 0 条、`mcp-path-discipline` 不在失败清单、新测通过）。

**既有红名单（基线豁免 · 57 条 / 30 文件 · 环境类）**：`bridge-selftest`、`checkpoint-default-on`、`cli-entry`、`governance-authority-passthrough`、`hard-gate-default-on`、`merged-entry`、`post-sync-verify.{e2e,repo-layout,security}`、`token-accounting-compaction-summary`、`token-velocity-partial-usage`、`tool-test-run-project-root`、`tool-type-check`、`version-ssot-check`、`agent/playbook-injection`、`code-review/*`、`scripts/check-defects`、`scripts/check-review-independence{,-crlf}`、`scripts/propose-guard`、`self-upgrade/*`（10 个）。共同根因：**git 脏工作区 + 仓库布局/版本漂移 + 脚本路径**（前几轮未提交改动与 `codelens-run/tmp-push/base/` 副本）。**不在本轮范围**，不立新单。

## ⑥ 交付物路径

| 类型 | 路径 |
|---|---|
| 轮次记录 | `docs/review/round122-rsi-round.md`（已落盘，含合并节供主日志追加） |
| 新增源码 | `server/src/services/mcp/mcp-path-discipline.ts` |
| 接线改动 | `server/src/services/mcp/mcp-manager.service.ts` |
| 新增测试 | `server/tests/mcp-path-discipline.test.ts`（6 条） |
| 破坏夹具 | `docs/review/_r122_mutation_probe.mjs`（4/4 KILLED） |
| 自用探针 | `docs/review/_r122_dogfood.mjs`（真实配置 PASS） |
| 辅助探针 | `docs/review/_r122_scan.mjs`、`_r122_item.mjs`、`_r122_sum.mjs`、`_r122_check_new.mjs` |
| 全量原始读数 | `server/docs/review/_r122_full_vitest.json`（vitest JSON reporter 落盘位置，因 `--root server` 相对解析） |
| 主日志合并节 | 见 `round122-rsi-round.md` 内「合并节（供主日志追加）」段，由记录方合并进 `RSI-REVIEW-LOG-NEW.md` |
| 提交 | `d1cda83`（10 文件精确路径，无既有脏文件被携带） |

## ⑦ 剩余 backlog

| 条目 | 状态 |
|---|---|
| `mcp-config-absolute-path-drift` | **本轮验收绿**（backlog 条目 status 由宿主侧/记录方改 `done` + `releasedIn`；CodeLens 写白名单不含 `server/self-upgrade/` 与 `.self-upgrade/`，**未直改**） |
| 其余 37 条 | done 28 / dropped-by-user 3 / resolved-by-codelens 4 / adopted-as-template 1 / resolved-by-convention 1 → **无 open 可择优项** |

**下一轮（轮 123）建议**：backlog 无 open 且 agentActionable 项 → 进入 §14 收敛判定路径。**但 H1–H5 硬门槛本轮未全绿**（H4 零红测试不成立：57 条既有红；H2 能力账本在白名单外未同步）→ 按 §14.1 **不具备进入软收敛判定资格**，需先处理既有红（环境类：git 脏工作区 + 脚本路径）与账本同步。

## ⑧ 自检读数

| 项 | 读数 |
|---|---|
| 本轮选单数 | 1（`mcp-config-absolute-path-drift`） |
| 变更单数 | 1（R122-C1，增强） |
| 四步齐全 | ✅ 判据/红 → 实现到绿 → 自用验用 → 对账 |
| 红→绿 | ✅ exit 1（模块不存在）→ 6 passed / exit 0 |
| 破坏夹具 | ✅ 4/4 KILLED（M2/M6 记为等价变异体，有据） |
| typecheck | ✅ exit 0 |
| 本轮新红 | **0** |
| 既有红 | 57 条 / 30 文件（基线豁免，环境类） |
| 写范围合规 | ✅ 仅 `server/src/`、`server/tests/`、`docs/review/` |
| 精确路径提交 | ✅ `d1cda83`，暂存区核对 = 本轮 10 文件，无既有脏文件 |
| 判据塔 | L0 pass / L1 pass / L2 unexec / L3 unexec；available 层 2/2，RunVerdict=pass |
| 账本同步 | 轮次记录 + 对账表已备；`CAPABILITY-LEDGER.md` 白名单外 → 记录方合并 |
| WIP | 1（串行）→ 本轮 1 单，已绿 |

**未完成项（如实标注）**：
- backlog 条目 `mcp-config-absolute-path-drift` 的 `status` 未直改为 `done`（`server/self-upgrade/` 与 `.self-upgrade/` 在写白名单外）→ 由记录方/有权限侧落。
- `CAPABILITY-LEDGER.md` 未直改（仓库根，不在写白名单）→ 记录方合并。
- `RSI-REVIEW-LOG-NEW.md` 未直读/直追加（840KB > 500KB）→ 合并节已备在轮次记录内。
- L2/L3 层本轮 unexec（无评估器接线），**未判 pass**，不冒充。

token 账：本轮 prompt=5449093 / completion=20414（来源：session_r122.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。

> 按 §15.2「拿不到时写『由宿主提供』，不许估算、不许编造」：原始空壳记录里的 `prompt=0 / completion=0` 是占位（非实测），此处如实标注为「由宿主提供」，待驱动补录 `session_r122.jsonl` summary 的实测值。