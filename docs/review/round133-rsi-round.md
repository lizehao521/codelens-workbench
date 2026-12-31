# 轮 133 · R133-C1 / R133-C2（定向重派；记录方续跑）

基线 `7a1cf76`（main）。任务单两张：C1 夹具层隔离 safe-delete 汇总计数；C2 修 10 条基线既存里「判据/数据面不同步」的明确项。本会话环境：`codelens-workbench`、Node v22.23.4、`core.autocrlf=true`；**宿主 safe-delete 垫片未注入**（`NODE_OPTIONS` / `CODEBUDDY_SAFE_DELETE_BULK_GUARD` / `_THRESHOLD` 三项均为空）。

## 变更单表

| 单号 | 类型 | 位置 | 现状 → 目标 | 判据 | 闸门 |
|---|---|---|---|---|---|
| R133-C1 | 修复（诊断） | 无代码改动 | 任务单假设「9 文件夹具删 50+ 文件」→ 实证：垫片按宿主工具调用计数、受害者 ≠ 加害者，当前通道红不可复现 | 11 文件同批实跑（每文件 1 worker） | vitest |
| R133-C2 | 修复 | `.gitattributes`（+10 行） | 三份字节钉死载体 `text/eol=unspecified` → `text eol=lf`；fresh clone 6024/6024/34071 == blob | persona 1 + doc-refs D0 2 | vitest + `check:doc-refs` |

## R133-C1 · 读数与根因（零改动）

- **复现尝试**：11 个涉事文件（任务单 9 + `write-occupancy-executor` / `.test`）同一 vitest 命令批量实跑（输出 `11 workers spawned`，即 isolate 默认按文件各起 1 个 worker，并非单进程）：**11 文件 / 48 用例 / 48 passed / rc=0**（76.8s）。日志全文 0 处 `SAFE_DELETE`。记录方复核复跑同读数（34.1s，`11 workers spawned`）。故本条结论依据的是垫片 `state.json` 证据 + 当前通道 env 为空，而非「同进程不累计」的负结果。
- **为什么本环境不红**：本会话进程环境里垫片三项变量全空（实跑 `process.env` 读数）。状态目录 `%TEMP%\codebuddy-safe-delete-bulk` 存在（22 个分桶），证明宿主在本机运行过，只是没注入到本通道。
- **根因（读垫片状态文件，只读）**：`state.json` 形如 `requests[callId].count`——按**宿主工具调用**累计、按仓库路径 sha256 分桶；`signal-call_00_CmS7….json` 载荷 `{count:50, threshold:50, scope:"turn", targets:["…codelens-wt-a\\server\\fs-read-default-lAV4vR"], targetCount:1}`。即：`fs-read-default-doc.test.ts` 的临时目录是**第 50 次删除的受害者**，它自己只删 1 个目录；计数来自同一宿主 turn 内此前所有工具调用（含 Agent 自身的 `fs.write`/`sys.exec`），与 vitest 进程内删了多少文件无关。
- **结论**：任务单前提（「同一进程跨文件累计删除数顶到阈值」）不成立；按单改 9 个文件的 cleanup 不会让 132 的红转绿，故**不改**。红只在「垫片注入 + 同一宿主 turn 内累计 50 次删除」的工作流下出现，属宿主态而非仓库态。
- **未动项**：9 文件 cleanup 代码原样；`closure-drill` / `agent-loop-e2e` 既有的 setImmediate / try-catch 隔离保持。

## R133-C2 · 红 → 绿

- **本工作树定向实跑**：6 文件 / 49 用例 / **49 passed / rc=0**（22.6s）。轮 132 报的 10 条在本 HEAD 已全部不红——`playbook-injection` 的 `sha12` 已在 `c3ba4d5` 做 CRLF 归一，`check-defects` 期望已在 HEAD 更新到 92，`sync-version.mjs` 已有 `beforeLf` 归一（`REFUSE_ROUNDTRIP` 不再触发），`merged-entry` 自带夹具不依赖兄弟仓 dist。
- **红复现**：`git clone . <tmp>`（同 commit、autocrlf=true）→ 检出 `PERSONA-CODELENS-V1.md` **6134B**（blob 6024）、`docs/prompt-book/CODELENS-EVOLUTION-PLAYBOOK-v4.1.md` **34561B**（blob 34071）。clone 内跑 persona + doc-refs + version-ssot + playbook + check-defects：**3 failed / 39 passed**——persona `expected 6134 to be 6024`；doc-refs `D0 v4.1 手册不达标：bytes=34561 sha256=9a898cf0…` ×2。与轮 132 的「persona CRLF 1 + doc-refs D0 2」逐条同构。
- **修法**：`.gitattributes` 追加三行 `text eol=lf`（persona 两份 + v4.1 手册），附注释说明钉死值 == blob 字节数。**零断言改动、零 skip**。
- **绿**：把更新后的 `.gitattributes` 复制进 clone、三文件 `git checkout --` 重检出 → 6024 / 6024 / 34071；复跑同组合 **5 文件 / 42 用例 / 42 passed / rc=0**（19.8s）。
- **旁证**：`codelens-wt-a`（132 现场、同 commit `05fc746`、autocrlf=true）persona 为 6134B——与 clone 复现一致，说明 132 的红是旧检出态，不是数据过期。
- **未动项（如实记录）**：`version-ssot` `REFUSE_ROUNDTRIP` 3 条与 `check-defects` 44 vs 92、`merged-entry` `/evo` 502 + CSP 2 条——在 clone 与本树均不复现，根因是 132 时的工作树态（旧检出 / 兄弟仓 dist 缺席），已在 HEAD 或环境侧消失，无可修对象。

## 回归

- 见收口正文三闸 + tsc 读数。
